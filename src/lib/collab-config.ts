/**
 * Resolves the authoritative Yjs WebSocket endpoint across local, LAN, and cloud hosting.
 *
 * Priority:
 * 1. Explicit `NEXT_PUBLIC_WS_URL` (for split deployments: e.g. Vercel/Netlify frontend + Render WS backend).
 * 2. Same-origin `/ws` endpoint using `wss:` on HTTPS and `ws:` on HTTP (for unified `server.js` / Render).
 */
export function getCollabWebSocketUrl(): string {
  const configured = process.env.NEXT_PUBLIC_WS_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }

  if (typeof window === 'undefined') {
    return 'ws://localhost:3000/ws';
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

export function getCollabDisplayEndpoint(): string {
  const url = getCollabWebSocketUrl();
  try {
    const parsed = new URL(url);
    return parsed.host + (parsed.pathname !== '/' ? parsed.pathname : '');
  } catch {
    return url;
  }
}
