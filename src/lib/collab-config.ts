/**
 * Resolves the authoritative Yjs WebSocket endpoint across local, LAN, and cloud hosting.
 *
 * Priority:
 * 1. Explicit `NEXT_PUBLIC_WS_URL` (for split deployments: e.g. Vercel/Netlify frontend + Render WS backend).
 *    Automatically normalizes `http://` -> `ws://` and `https://` -> `wss://`.
 * 2. Same-origin `/ws` endpoint using `wss:` on HTTPS and `ws:` on HTTP (for unified `server.js` / Render).
 */
export function getCollabWebSocketUrl(): string {
  const configured = process.env.NEXT_PUBLIC_WS_URL?.trim();
  if (configured) {
    return configured
      .replace(/^https:\/\//i, 'wss://')
      .replace(/^http:\/\//i, 'ws://')
      .replace(/\/+$/, '');
  }

  if (typeof window === 'undefined') {
    return 'ws://localhost:3000/ws';
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

/**
 * Returns a human-readable warning if the app is running on a known serverless host
 * (Vercel / Netlify) without NEXT_PUBLIC_WS_URL configured.
 */
export function getCollabConfigWarning(): string | null {
  if (process.env.NEXT_PUBLIC_WS_URL?.trim()) return null;
  if (typeof window === 'undefined') return null;

  const host = window.location.hostname.toLowerCase();
  if (host.endsWith('.vercel.app') || host.endsWith('.netlify.app')) {
    return 'Serverless host detected without NEXT_PUBLIC_WS_URL. Set NEXT_PUBLIC_WS_URL to your Render WebSocket URL (wss://...) so devices can sync.';
  }
  return null;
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
