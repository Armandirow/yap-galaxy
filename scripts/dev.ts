import { spawn } from 'node:child_process';

// Runs the game server (restarting on change) and Vite together. Extra args go to Vite.
const children = [
  spawn(process.execPath, ['--watch', 'src/server/index.ts'], { stdio: 'inherit' }),
  spawn('node_modules/.bin/vite', process.argv.slice(2), { stdio: 'inherit' }),
];

let stopping = false;
function stop(code: number): void {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  process.exitCode = code;
}
for (const child of children) child.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
