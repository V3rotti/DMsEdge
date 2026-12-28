import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from '../helper/node_modules/ws/wrapper.mjs';
import { createServer } from '../helper/server.mjs';

const config = { pairingKey: 'testkey', syrinscapeToken: '' };
const FORGE = 'https://spiel.forge-vtt.com';

async function start() {
  const server = createServer({ config, sounds: () => [], dryRun: true, log: () => {}, timeout: 200 });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, port: server.address().port };
}
function client(port, path, origin) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { origin });
  const queue = [], waiting = [];
  ws.on('message', d => { const m = JSON.parse(d); waiting.length ? waiting.shift()(m) : queue.push(m); });
  ws.next = () => queue.length ? Promise.resolve(queue.shift()) : new Promise(r => waiting.push(r));
  ws.say = m => ws.send(JSON.stringify(m));
  ws.opened = new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  ws.closed = new Promise(r => ws.on('close', r));
  return ws;
}

test('Foundry-Zugang nur von Forge und mit Schlüssel', async () => {
  const { server, port } = await start();
  await assert.rejects(client(port, '/foundry', 'https://evil.example').opened, /403/);
  await assert.rejects(client(port, '/foundry', 'https://forge-vtt.com.evil.example').opened, /403/);
  const ws = client(port, '/foundry', FORGE);
  await ws.opened;
  ws.say({ type: 'hello', key: 'falsch' });
  assert.equal(await ws.closed, 4003);
  server.stop();
});

test('fremde Oberfläche (auch Origin null) braucht den Schlüssel', async () => {
  const { server, port } = await start();
  for (const origin of ['null', 'https://evil.example']) {
    const bad = client(port, '/ui', origin);
    await bad.opened;
    bad.say({ type: 'sound', id: 1, cmd: { op: 'stopAll' } });
    assert.equal(await bad.closed, 4003);
  }
  const ok = client(port, '/ui', 'null');
  await ok.opened;
  ok.say({ type: 'hello', key: 'testkey' });
  assert.equal((await ok.next()).type, 'init');
  server.stop();
});

test('ohne Foundry: Sounds direkt, Spielbefehle mit Fehler', async () => {
  const { server, port } = await start();
  const ui = client(port, '/ui', `http://127.0.0.1:${port}`);
  await ui.opened;
  await ui.next(); await ui.next();
  ui.say({ type: 'sound', id: 1, cmd: { op: 'play', kind: 'moods', id: 5 } });
  assert.deepEqual(await ui.next(), { type: 'reply', id: 1, result: null });
  ui.say({ type: 'command', id: 2, op: 'nextTurn' });
  assert.match((await ui.next()).error, /not connected/);
  server.stop();
});

test('mit Foundry: Antwort, Zeitüberschreitung, Trennen, neu verbinden', async () => {
  const { server, port } = await start();
  const ui = client(port, '/ui', `http://127.0.0.1:${port}`);
  await ui.opened;
  await ui.next(); await ui.next();
  for (let round = 0; round < 2; round++) {
    const foundry = client(port, '/foundry', FORGE);
    await foundry.opened;
    foundry.say({ type: 'hello', key: 'testkey' });
    assert.equal((await foundry.next()).type, 'welcome');
    assert.equal((await ui.next()).connected, true);

    ui.say({ type: 'sound', id: 7, cmd: { op: 'volume', step: 0.05 } });
    const asked = await foundry.next();
    assert.equal(asked.op, 'sound');
    foundry.say({ type: 'reply', id: asked.id, result: 55 });
    assert.deepEqual(await ui.next(), { type: 'reply', id: 7, result: 55 });

    ui.say({ type: 'command', id: 8, op: 'nextTurn' });
    await foundry.next();
    assert.match((await ui.next()).error, /did not answer/);

    foundry.close();
    assert.equal((await ui.next()).connected, false);
  }
  server.stop();
});
