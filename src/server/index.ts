import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 8788);
createServer((_req, res) => res.writeHead(404).end()).listen(port);
