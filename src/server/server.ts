import { randomInt } from 'node:crypto';
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { boardRow, type BoardRow } from '../shared/board.ts';
import { PROTOCOL_VERSION, clientMsg } from '../shared/protocol.ts';
import { createWorld } from '../shared/sim.ts';
import type { World } from '../shared/types.ts';
import { openDb } from './db.ts';
import { newRoomCode, newTeamName } from './identity.ts';
import { bucketsBy } from './limits.ts';
import { Room, send, type Connection } from './room.ts';
import { serveStatic } from './static.ts';

export interface ServerOptions {
  port: number;
  now: () => number;
  /** 0 disables the timer; call tick() by hand. */
  tickMs: number;
  dbPath?: string;
  staticDir?: string;
  allowedOrigins?: string[];
  /** How long a socket may stay silent before saying hello. */
  helloMs?: number;
  /** Builds the sky for a new room. */
  newRoom?: (now: number) => World;
}

const HELLO_MS = 10_000;
const PING_MS = 30_000;
/** Six players with a few tabs each, from behind one address. */
const SOCKETS_PER_ADDRESS = 24;
/** A client this far behind is not reading at all. */
const DEAD_BACKLOG_BYTES = 8_000_000;

export interface GameServer { port: number; tick(): void; close(): Promise<void> }

function parseJson(data: RawData): unknown {
  try {
    return JSON.parse(String(data));
  } catch {
    return undefined;
  }
}

export async function createServer(opts: ServerOptions): Promise<GameServer> {
  const { now } = opts;
  const newRoom = opts.newRoom ?? ((at: number) => createWorld(randomInt(2 ** 31), at, newTeamName()));
  const db = openDb(opts.dbPath ?? ':memory:', now);
  /** Rooms with someone in them; the rest live only in the database. */
  const rooms = new Map<string, Room>();
  function open(code: string): Room | null {
    const running = rooms.get(code);
    if (running) return running;
    const world = db.load(code);
    if (!world || world === 'broken') return null;
    const room = new Room(code, world, now, db);
    rooms.set(code, room);
    return room;
  }
  function unload(room: Room): void {
    if (!room.empty) return;
    room.save();
    rooms.delete(room.code);
  }
  /** Every listed team, best first. The asker's own row is marked; room codes are never sent. */
  function board(own: string | null): (BoardRow & { you: boolean })[] {
    const rows = new Map(db.boards().map((row) => [row.code, JSON.parse(row.board) as BoardRow | null]));
    for (const room of rooms.values()) rows.set(room.code, boardRow(room.world));
    return [...rows]
      .flatMap(([code, row]) => (row ? [{ ...row, you: code === own }] : []))
      .sort((a, b) => b.best.unlocked - a.best.unlocked)
      .slice(0, 50);
  }
  const mayCreate = bucketsBy(10 / 3600, 10, now);
  const mayHello = bucketsBy(30 / 60, 30, now);
  const mayRead = bucketsBy(2, 30, now);

  const http = createHttpServer((req, res) => {
    try {
      handle(req, res);
    } catch (error) {
      console.error('request failed:', (error as Error).message);
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
  function handle(req: IncomingMessage, res: ServerResponse): void {
    if (req.method === 'POST' && req.url === '/api/rooms') {
      if (!mayCreate(req.socket.remoteAddress ?? '')) {
        res.writeHead(429).end();
        return;
      }
      const code = newRoomCode();
      const sky = newRoom(now());
      db.save(code, sky, JSON.stringify(boardRow(sky)));
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ code }));
      return;
    }
    // Split by hand: URL() throws on paths such as `//`.
    const [path, query] = (req.url ?? '/').split('?', 2);
    if (req.method === 'GET' && path === '/api/board') {
      if (!mayRead(req.socket.remoteAddress ?? '')) {
        res.writeHead(429).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end(JSON.stringify(board(new URLSearchParams(query).get('code'))));
      return;
    }
    if (opts.staticDir) void serveStatic(opts.staticDir, req, res);
    else res.writeHead(404).end();
  }

  const originAllowed = (req: IncomingMessage): boolean => {
    const origin = req.headers.origin;
    if (!origin) return true;
    if (opts.allowedOrigins?.includes(origin)) return true;
    return URL.canParse(origin) && new URL(origin).host === req.headers.host;
  };

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  http.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    if (req.url !== '/ws' || !originAllowed(req)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => connect(ws, req.socket.remoteAddress ?? ''));
  });

  const openSockets = new Map<string, number>();
  /** Sockets that have answered since the last ping. */
  const alive = new WeakSet<WebSocket>();

  function connect(ws: WebSocket, address: string): void {
    const held = openSockets.get(address) ?? 0;
    if (held >= SOCKETS_PER_ADDRESS) {
      ws.close(1013);
      return;
    }
    openSockets.set(address, held + 1);
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    const silent = setTimeout(() => ws.terminate(), opts.helloMs ?? HELLO_MS);
    ws.on('close', () => {
      clearTimeout(silent);
      const left = openSockets.get(address)! - 1;
      if (left > 0) openSockets.set(address, left);
      else openSockets.delete(address);
    });
    let seat: { room: Room; connection: Connection } | null = null;
    // Oversized or malformed frames raise here; ws closes the socket itself.
    ws.on('error', () => {});
    ws.on('close', () => {
      if (!seat) return;
      const { room, connection } = seat;
      seat = null;
      // After close() the room is already saved and gone.
      if (rooms.get(room.code) !== room) return;
      room.drop(connection);
      unload(room);
    });
    ws.on('message', (data) => {
      try {
        receive(data);
      } catch (error) {
        console.error('message failed:', (error as Error).message);
        ws.close(1011);
      }
    });
    function receive(data: RawData): void {
      const raw = parseJson(data);
      const hello = raw as { t?: unknown; v?: unknown } | null | undefined;
      if (hello?.t === 'hello' && hello.v !== PROTOCOL_VERSION) {
        send(ws, { t: 'error', code: 'version' });
        ws.close();
        return;
      }
      const parsed = clientMsg.safeParse(raw);
      if (!parsed.success || (parsed.data.t === 'hello') !== (seat === null)) {
        send(ws, { t: 'error', code: 'bad_message' });
        if (!seat) ws.close();
        return;
      }
      const msg = parsed.data;
      if (msg.t !== 'hello') {
        seat!.room.handle(seat!.connection, msg);
        return;
      }
      if (!mayHello(address)) {
        ws.close(1013);
        return;
      }
      const room = open(msg.code);
      if (!room) {
        send(ws, { t: 'error', code: 'not_found' });
        ws.close();
        return;
      }
      const connection = room.enter(ws, msg);
      if (connection) {
        clearTimeout(silent);
        seat = { room, connection };
      } else {
        ws.close();
        unload(room);
      }
    }
  }

  const tick = () => {
    for (const room of rooms.values()) room.tick();
  };
  const timer = opts.tickMs > 0 ? setInterval(tick, opts.tickMs) : null;
  // A phone that leaves the network never says so; without this it would hold its seat for minutes.
  const pinger = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!alive.has(ws) || ws.bufferedAmount > DEAD_BACKLOG_BYTES) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, PING_MS);

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(opts.port, () => resolve());
  });

  return {
    port: (http.address() as AddressInfo).port,
    tick,
    async close() {
      if (timer) clearInterval(timer);
      clearInterval(pinger);
      for (const room of rooms.values()) room.shutdown();
      rooms.clear();
      for (const ws of sockets.clients) ws.terminate();
      sockets.close();
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
      db.close();
    },
  };
}
