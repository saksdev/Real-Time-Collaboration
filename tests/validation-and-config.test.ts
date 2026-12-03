import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeRoomId,
  sanitizeCssStringContent,
  sanitizeDisplayName,
  sanitizeHexColor,
} from '../src/lib/validation.ts';
import { stripBasicTypeScriptTypes } from '../src/lib/code-runner.ts';
import { getCollabConfigWarning, getCollabWebSocketUrl } from '../src/lib/collab-config.ts';

test('normalizeRoomId strips unsafe characters and uppercases', () => {
  assert.equal(normalizeRoomId('  alpha-1_beta  '), 'ALPHA-1_BETA');
  assert.equal(normalizeRoomId('../etc/passwd?foo=bar'), 'ETCPASSWDFOOBAR');
  assert.equal(normalizeRoomId('a'.repeat(50)).length, 32);
});

test('sanitizeDisplayName removes control chars and truncates cleanly', () => {
  assert.equal(sanitizeDisplayName('  Alice\u0000\n  '), 'Alice');
  assert.equal(sanitizeDisplayName('B'.repeat(50)).length, 32);
});

test('sanitizeHexColor blocks CSS injection payloads', () => {
  assert.equal(sanitizeHexColor('#3f51b5'), '#3f51b5');
  assert.equal(sanitizeHexColor('red; } body { display: none; } /*'), '#6366f1');
  assert.equal(sanitizeHexColor('#123'), '#6366f1');
  assert.equal(sanitizeHexColor(undefined, '#00bcd4'), '#00bcd4');
});

test('sanitizeCssStringContent escapes quotes, backslashes, and strips newlines', () => {
  assert.equal(sanitizeCssStringContent('Bob" \\test\n'), 'Bob\\" \\\\test');
});

test('stripBasicTypeScriptTypes prepares simple TS snippets for worker execution', () => {
  const tsCode = [
    'interface User { name: string; }',
    'type Id = string;',
    'function greet(name: string, count: number): string {',
    '  return name.repeat(count);',
    '}',
  ].join('\n');
  const stripped = stripBasicTypeScriptTypes(tsCode);
  assert.equal(stripped.includes('interface User'), false);
  assert.equal(stripped.includes('type Id'), false);
  assert.equal(stripped.includes('function greet(name, count)'), true);
});

test('getCollabWebSocketUrl resolves env override and window origins', () => {
  const prevEnv = process.env.NEXT_PUBLIC_WS_URL;
  const prevWindow = (globalThis as { window?: unknown }).window;

  try {
    process.env.NEXT_PUBLIC_WS_URL = 'https://docsync-ws.onrender.com///';
    assert.equal(getCollabWebSocketUrl(), 'wss://docsync-ws.onrender.com');
    assert.equal(getCollabConfigWarning(), null);

    delete process.env.NEXT_PUBLIC_WS_URL;
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'app.vercel.app', hostname: 'app.vercel.app' },
    };
    assert.equal(getCollabWebSocketUrl(), 'wss://app.vercel.app/ws');
    assert.equal(typeof getCollabConfigWarning(), 'string');

    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'app.onrender.com', hostname: 'app.onrender.com' },
    };
    assert.equal(getCollabWebSocketUrl(), 'wss://app.onrender.com/ws');
    assert.equal(getCollabConfigWarning(), null);

    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'http:', host: '10.125.225.85:3000', hostname: '10.125.225.85' },
    };
    assert.equal(getCollabWebSocketUrl(), 'ws://10.125.225.85:3000/ws');
  } finally {
    if (prevEnv === undefined) delete process.env.NEXT_PUBLIC_WS_URL;
    else process.env.NEXT_PUBLIC_WS_URL = prevEnv;
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});
