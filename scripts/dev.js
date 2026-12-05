import { spawn } from 'node:child_process';

const root = process.cwd();
const node = process.execPath;
const api = spawn(node, ['server/dev-server.js'], { cwd: root, stdio: 'inherit', env: process.env });
const vite = spawn(node, ['node_modules/vite/bin/vite.js', '--host', '0.0.0.0', '--port', String(process.env.PORT || 3000), '--strictPort'], { cwd: root, stdio: 'inherit', env: process.env });
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  api.kill('SIGTERM'); vite.kill('SIGTERM');
  setTimeout(() => process.exit(code), 250).unref();
}
api.on('exit', (code) => { if (!stopping) stop(code || 1); });
vite.on('exit', (code) => { if (!stopping) stop(code || 1); });
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
