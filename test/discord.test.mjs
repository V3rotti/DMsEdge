import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createDiscord } from '../helper/discord.mjs';

const frame = (op, data) => {
  const body = Buffer.from(JSON.stringify(data));
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
};

// Nachgestellte Discord-App. Das erste Zugriffstoken ist abgelaufen.
function fakeDiscord(path) {
  const seen = [];
  const clients = new Set();
  let mute = false;
  let channel = null;
  const server = net.createServer(sock => {
    clients.add(sock);
    sock.on('data', data => {
      while (data.length) {
        const op = data.readInt32LE(0);
        const end = 8 + data.readInt32LE(4);
        const msg = JSON.parse(data.subarray(8, end));
        data = data.subarray(end);
        if (op === 0) { sock.write(frame(1, { cmd: 'DISPATCH', evt: 'READY', data: {} })); continue; }
        seen.push(msg);
        const reply = (d, evt) => sock.write(frame(1, { cmd: msg.cmd, nonce: msg.nonce, data: d, evt }));
        if (msg.cmd === 'AUTHENTICATE' && msg.args.access_token !== 'new') reply({ message: 'Invalid token' }, 'ERROR');
        else if (msg.cmd === 'SET_VOICE_SETTINGS') { mute = msg.args.mute ?? mute; reply({ mute, deaf: false }); }
        else if (msg.cmd === 'GET_VOICE_SETTINGS') reply({ mute, deaf: false });
        else if (msg.cmd === 'GET_SELECTED_VOICE_CHANNEL') reply(channel);
        else if (msg.cmd === 'SELECT_VOICE_CHANNEL') { channel = msg.args.channel_id && { id: msg.args.channel_id, name: 'Voice' }; reply(channel); }
        else if (msg.cmd === 'GET_CHANNEL') reply({ guild_id: '77' });
        else reply({});
      }
    });
  });
  return new Promise(r => server.listen(path, () => r({ seen, close: () => { clients.forEach(c => c.destroy()); server.close(); } })));
}

const until = async check => {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise(r => setTimeout(r, 10));
  }
  throw new Error('timeout');
};

test('discord: refresh, mute, channels, app closed', async () => {
  const path = `\\\\?\\pipe\\dmsedge-test-${process.pid}`;
  const fake = await fakeDiscord(path);
  let store = { clientId: '1', access: 'old', refresh: 'r' };
  const links = [];
  const discord = createDiscord({
    load: () => store, save: v => { store = v; }, pipes: [path], retry: 50, openUrl: url => links.push(url),
    fetch: async () => ({ ok: true, json: async () => ({ access_token: 'new', refresh_token: 'r2' }) })
  });
  discord.start();
  await until(() => discord.state().status === 'ok');
  assert.equal(store.refresh, 'r2');

  await discord.run('mute');
  assert.equal(discord.state().mute, true);

  await assert.rejects(discord.run('open', { id: '9' }), /Unknown channel/);
  await discord.run('pin', { id: '9', name: 'DoD', guild: 'G', type: 2 });
  await discord.run('pin', { id: '8', name: 'tavern', guild: 'G', type: 0 });
  await discord.run('open', { id: '9' });
  assert.equal(discord.state().voice.id, '9');
  await discord.run('open', { id: '9' });
  assert.equal(discord.state().voice, null);
  await discord.run('open', { id: '8' });
  assert.equal(fake.seen.at(-1).cmd, 'SELECT_TEXT_CHANNEL');

  await discord.run('pin', { id: '7', name: 'forum', guild: 'G', type: 15 });
  await discord.run('open', { id: '7' });
  assert.deepEqual(links, ['discord://-/channels/77/7']);

  fake.close();
  await until(() => discord.state().status === 'offline');
  await assert.rejects(discord.run('mute'), /not running/);
  discord.stop();
});

test('discord: network error at startup is retried without asking again', async () => {
  const path = `\\\\?\\pipe\\dmsedge-test-net-${process.pid}`;
  const fake = await fakeDiscord(path);
  let store = { clientId: '1', access: 'old', refresh: 'r' };
  let calls = 0;
  const seen = [];
  const discord = createDiscord({
    load: () => store, save: v => { store = v; }, pipes: [path], retry: 50,
    fetch: async () => {
      if (!calls++) throw new Error('fetch failed');
      return { ok: true, json: async () => ({ access_token: 'new', refresh_token: 'r2' }) };
    }
  });
  discord.onChange(s => seen.push(s.status));
  discord.start();
  await until(() => discord.state().status === 'ok');
  assert.ok(!seen.includes('unauthorized'));
  discord.stop();
  fake.close();
});
