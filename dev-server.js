const { spawn } = require('child_process');
const path = require('path');

console.log('\x1b[36m%s\x1b[0m', '🚀 Starting DocSync PRO Signal Server (ws-server.js)...');
const wsServer = spawn('node', [path.join(__dirname, 'ws-server.js')], {
  stdio: 'inherit',
  shell: true
});

console.log('\x1b[35m%s\x1b[0m', '⚡ Starting Next.js App Server (http://localhost:3000)...');
const nextDev = spawn('npx', ['next', 'dev'], {
  stdio: 'inherit',
  shell: true
});

const cleanup = () => {
  try {
    wsServer.kill();
    nextDev.kill();
  } catch {}
  process.exit();
};

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
