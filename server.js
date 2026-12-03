const http = require('http');
const os = require('os');
const next = require('next');
const { setupWSConnection, docs } = require('y-websocket/bin/utils');

const { WebSocketServer } = require('ws');

const isProd = process.argv.includes('--prod') || (!process.argv.includes('--dev') && process.env.NODE_ENV === 'production');
const dev = !isProd;
// Never read process.env.HOSTNAME: Docker/Render sets HOSTNAME to the container pod ID.
const bindHost = process.env.BIND_HOST || '0.0.0.0';
const port = parseInt(process.env.PORT || '3000', 10);

const app = next({ dev, hostname: bindHost, port });
const handle = app.getRequestHandler();

function getLanAddresses() {
  const addresses = [];
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        addresses.push(iface.address);
      }
    }
  }
  return addresses;
}

const MAX_WS_PAYLOAD_BYTES = 10 * 1024 * 1024;
const MAX_DOC_NAME_LENGTH = 128;

function sanitizeDocName(raw) {
  return decodeURIComponent(raw || 'default')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, MAX_DOC_NAME_LENGTH) || 'default';
}

app.prepare().then(() => {
  const nextUpgradeHandler = app.getUpgradeHandler();
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
    perMessageDeflate: false,
  });

  wss.on('error', (err) => {
    console.error('[DocSync PRO] WebSocketServer error:', err);
  });

  const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];

    if (reqPath === '/ws-health') {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify({
        status: 'ok',
        mode: dev ? 'development' : 'production',
        activeRooms: docs.size,
        uptimeSeconds: Math.floor(process.uptime()),
      }));
      return;
    }

    handle(req, res);
  });

  // Keep-alive timeouts aligned for cloud reverse proxies (Render / Cloudflare / ALB)
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;

  server.on('upgrade', (request, socket, head) => {
    const reqPath = (request.url || '/').split('?')[0];

    if (reqPath === '/ws' || reqPath.startsWith('/ws/')) {
      const rawRoom = reqPath.replace(/^\/ws\/?/, '');
      const docName = sanitizeDocName(rawRoom);

      if (typeof socket.setNoDelay === 'function') {
        socket.setNoDelay(true);
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        ws.on('error', () => {});
        setupWSConnection(ws, request, { docName, gc: true });
      });
      return;
    }

    // Forward Next.js HMR and framework WebSocket upgrades
    nextUpgradeHandler(request, socket, head);
  });

  server.listen(port, bindHost, () => {
    const lanIps = getLanAddresses();
    console.log('');
    console.log(`\x1b[36m[DocSync PRO]\x1b[0m Unified Server (${dev ? 'development' : 'production'})`);
    console.log(`  Bind:       ${bindHost}:${port}`);
    console.log(`  Local:      http://localhost:${port}`);
    for (const ip of lanIps) {
      console.log(`  Network:    http://${ip}:${port}`);
    }
    console.log(`  WebSocket:  ws://localhost:${port}/ws`);
    console.log('');
  });

  const shutdown = () => {
    wss.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
});
