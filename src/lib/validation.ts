const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ROOM_ID_SANITIZE_RE = /[^A-Z0-9_-]/g;

export const MAX_ROOM_ID_LENGTH = 32;
export const MAX_DISPLAY_NAME_LENGTH = 32;
export const MAX_CHAT_MESSAGE_LENGTH = 2000;

export const PEER_PALETTE = [
  '#f44336',
  '#e91e63',
  '#9c27b0',
  '#673ab7',
  '#3f51b5',
  '#2196f3',
  '#03a9f4',
  '#00bcd4',
  '#009688',
  '#4caf50',
  '#8bc34a',
  '#ff9800',
  '#ff5722',
] as const;

export function normalizeRoomId(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(ROOM_ID_SANITIZE_RE, '')
    .slice(0, MAX_ROOM_ID_LENGTH);
}

export function sanitizeDisplayName(raw: string): string {
  // Strip control characters and collapse surrounding whitespace
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, MAX_DISPLAY_NAME_LENGTH);
}

export function sanitizeHexColor(raw: string | undefined, fallback = '#6366f1'): string {
  if (raw && HEX_COLOR_RE.test(raw)) {
    return raw;
  }
  return fallback;
}

export function sanitizeCssStringContent(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .slice(0, MAX_DISPLAY_NAME_LENGTH);
}
