import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import ws from 'ws';

const TEST_PORT = 14321;

function waitForServerReady(url, timeoutMs = 5000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      http
        .get(url, (res) => {
          let body = '';
          res.on('data', (chunk) => {
            body += chunk;
          });
          res.on('end', () => resolve({ status: res.statusCode, body }));
        })
        .on('error', () => {
          if (Date.now() - start > timeoutMs) {
            reject(new Error('Timed out waiting for ws-server.js'));
            return;
          }
          setTimeout(attempt, 100);
        });
    };
    attempt();
  });
}

test('ws-server.js serves health check and syncs multi-client Yjs edits & awareness', async () => {
  const serverProcess = spawn('node', [path.resolve('ws-server.js')], {
    env: { ...process.env, PORT: String(TEST_PORT), HOST: '127.0.0.1' },
    stdio: 'ignore',
  });

  let provider1;
  let provider2;
  const doc1 = new Y.Doc();
  const doc2 = new Y.Doc();

  try {
    const health = await waitForServerReady(`http://127.0.0.1:${TEST_PORT}/health`);
    assert.equal(health.status, 200);
    const parsed = JSON.parse(health.body);
    assert.equal(parsed.status, 'ok');

    const room = `integration-room-${Date.now()}`;
    provider1 = new WebsocketProvider(`ws://127.0.0.1:${TEST_PORT}/ws`, room, doc1, {
      WebSocketPolyfill: ws,
      disableBc: true,
    });
    provider2 = new WebsocketProvider(`ws://127.0.0.1:${TEST_PORT}/ws`, room, doc2, {
      WebSocketPolyfill: ws,
      disableBc: true,
    });

    provider1.awareness.setLocalStateField('user', { name: 'Alice', color: '#3f51b5' });
    provider2.awareness.setLocalStateField('user', { name: 'Bob', color: '#4caf50' });

    await new Promise((resolve) => {
      const check = () => {
        if (provider1.synced && provider2.synced) resolve();
        else setTimeout(check, 50);
      };
      check();
    });

    doc1.getText('monaco').insert(0, 'function add(a, b) {\n  return a + b;\n}');
    await new Promise((resolve) => setTimeout(resolve, 250));

    assert.equal(doc2.getText('monaco').toString(), 'function add(a, b) {\n  return a + b;\n}');
    assert.equal(provider2.awareness.getStates().size, 2);
  } finally {
    provider1?.destroy();
    provider2?.destroy();
    doc1.destroy();
    doc2.destroy();
    serverProcess.kill();
  }
});
