const http = require('http');
const { setupWSConnection, docs } = require('y-websocket/bin/utils');

const { WebSocketServer } = require('ws');

const port = parseInt(process.env.PORT || '1234', 10);
const host = process.env.HOST || '0.0.0.0';
const MAX_WS_PAYLOAD_BYTES = 10 * 1024 * 1024;
const MAX_DOC_NAME_LENGTH = 128;

function sanitizeDocName(raw) {
  return decodeURIComponent(raw || 'default')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, MAX_DOC_NAME_LENGTH) || 'default';
}

const server = http.createServer((req, res) => {
  const reqPath = (req.url || '/').split('?')[0];
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(
    JSON.stringify({
      service: 'DocSync PRO Signal Server',
      status: 'ok',
      path: reqPath,
      activeRooms: docs.size,
      uptimeSeconds: Math.floor(process.uptime()),
    })
  );
});

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_WS_PAYLOAD_BYTES,
  perMessageDeflate: false,
});

wss.on('error', (err) => {
  console.error('[DocSync Signal Server] WebSocketServer error:', err);
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

server.on('upgrade', (request, socket, head) => {
  const reqPath = (request.url || '/').split('?')[0];
  // Support both /<room> and /ws/<room>
  const normalized = reqPath.startsWith('/ws/')
    ? reqPath.replace(/^\/ws\//, '')
    : reqPath.replace(/^\//, '');
  const docName = sanitizeDocName(normalized);

  if (typeof socket.setNoDelay === 'function') {
    socket.setNoDelay(true);
  }
  wss.handleUpgrade(request, socket, head, (ws) => {
    ws.on('error', () => {});
    setupWSConnection(ws, request, { docName, gc: true });
  });
});

server.listen(port, host, () => {
  console.log(`\x1b[36m[DocSync Signal Server]\x1b[0m Listening on ${host}:${port}`);
});

const shutdown = () => {
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
