// Discord über die lokale Schnittstelle der Desktop-App (IPC). Läuft ohne Foundry.
// Die Verbindung bleibt offen: Discord verwirft Stummschaltungen, sobald die steuernde App trennt.
import net from 'node:net';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';

const PIPES = Array.from({ length: 10 }, (_, i) => `\\\\?\\pipe\\discord-ipc-${i}`);
const REDIRECT = 'http://127.0.0.1';
// Text, Sprache, Ankündigungen, Bühne, Forum
const CHANNEL_TYPES = [0, 2, 5, 13, 15];
const VOICE_TYPES = [2, 13];
// Foren lehnt SELECT_TEXT_CHANNEL ab, sie werden über einen Discord-Link geöffnet.
const FORUM = 15;
const openLink = url => execFile('rundll32.exe', ['url.dll,FileProtocolHandler', url]);

export function createDiscord({ load, save, pipes = PIPES, fetch: http = globalThis.fetch, log = () => {}, retry = 5000, openUrl = openLink }) {
  let sock = null;
  let timer;
  let stopped = false;
  let status = 'offline';
  let voice = { mute: false, deaf: false };
  let channel = null;
  let listener = () => {};
  const waiting = new Map();

  const state = () => ({
    status, mute: voice.mute, deaf: voice.deaf, voice: channel,
    channels: load().channels ?? []
  });
  const changed = () => listener(state());
  const setStatus = next => { status = next; changed(); };

  const write = (op, data) => {
    const body = Buffer.from(JSON.stringify(data));
    const head = Buffer.alloc(8);
    head.writeInt32LE(op, 0);
    head.writeInt32LE(body.length, 4);
    sock.write(Buffer.concat([head, body]));
  };

  function rpc(cmd, args = {}, evt, wait = 10000) {
    return new Promise((resolve, reject) => {
      if (!sock) return reject(new Error('Discord is not running'));
      const nonce = crypto.randomUUID();
      const t = setTimeout(() => { waiting.delete(nonce); reject(new Error('Discord did not answer')); }, wait);
      waiting.set(nonce, { resolve, reject, t });
      write(1, { cmd, args, nonce, ...(evt && { evt }) });
    });
  }

  const setVoice = data => { voice = { mute: !!data.mute, deaf: !!data.deaf }; changed(); };
  const setChannel = data => { channel = data ? { id: data.id, name: data.name } : null; changed(); };

  function receive(op, msg) {
    if (op === 3) return write(4, msg);
    if (op === 2) return sock.destroy();
    if (msg.evt === 'READY') return login();
    const entry = waiting.get(msg.nonce);
    if (entry) {
      waiting.delete(msg.nonce);
      clearTimeout(entry.t);
      if (msg.evt !== 'ERROR') return entry.resolve(msg.data);
      return entry.reject(Object.assign(new Error(msg.data?.message || 'Discord refused the command'), { refused: true }));
    }
    if (msg.evt === 'VOICE_SETTINGS_UPDATE') setVoice(msg.data);
    if (msg.evt === 'VOICE_CHANNEL_SELECT') refreshChannel();
  }

  const refreshChannel = () => rpc('GET_SELECTED_VOICE_CHANNEL').then(setChannel, e => log(`Discord: ${e.message}`));

  async function token(params) {
    const { clientId } = load();
    const res = await http('https://discord.com/api/oauth2/token', { method: 'POST', body: new URLSearchParams({ client_id: clientId, ...params }) });
    const data = await res.json();
    if (!res.ok) {
      const refused = res.status === 400 || res.status === 401;
      throw Object.assign(new Error(`Discord login failed (${res.status} ${data.error ?? ''})`), { refused });
    }
    save({ ...load(), access: data.access_token, refresh: data.refresh_token });
  }

  async function ready() {
    await rpc('AUTHENTICATE', { access_token: load().access });
    await rpc('SUBSCRIBE', {}, 'VOICE_SETTINGS_UPDATE');
    await rpc('SUBSCRIBE', {}, 'VOICE_CHANNEL_SELECT');
    voice = await rpc('GET_VOICE_SETTINGS').then(v => ({ mute: !!v.mute, deaf: !!v.deaf }));
    await refreshChannel();
    setStatus('ok');
  }

  async function login() {
    try {
      if (!load().access) return setStatus('unauthorized');
      try {
        await ready();
      } catch (e) {
        // Zugriffstoken gelten nur einige Tage.
        if (!e.refused || !load().refresh) throw e;
        await token({ grant_type: 'refresh_token', refresh_token: load().refresh });
        await ready();
      }
    } catch (e) {
      log(`Discord: ${e.message}`);
      // Neu autorisieren nur bei echter Ablehnung. Sonst (Netz noch nicht da, Discord
      // startet gerade) die Verbindung neu aufbauen.
      if (!e.refused) sock?.destroy();
      else if (sock) setStatus('unauthorized');
    }
  }

  // Öffnet in Discord das Fenster "Autorisieren".
  async function authorize() {
    const verifier = crypto.randomBytes(48).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const { code } = await rpc('AUTHORIZE', { client_id: load().clientId, scopes: ['rpc'], code_challenge: challenge, code_challenge_method: 'S256' }, undefined, 120000);
    await token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: REDIRECT });
    await ready();
  }

  function open(index = 0) {
    if (stopped) return;
    if (!load().clientId || index >= pipes.length) {
      timer = setTimeout(open, retry);
      return;
    }
    let buffer = Buffer.alloc(0);
    let connected = false;
    const s = net.connect(pipes[index]);
    s.on('connect', () => { connected = true; sock = s; write(0, { v: 1, client_id: load().clientId }); });
    s.on('data', data => {
      buffer = Buffer.concat([buffer, data]);
      while (buffer.length >= 8 && buffer.length >= 8 + buffer.readInt32LE(4)) {
        const op = buffer.readInt32LE(0);
        const end = 8 + buffer.readInt32LE(4);
        const body = buffer.subarray(8, end);
        buffer = buffer.subarray(end);
        try { receive(op, JSON.parse(body)); } catch (e) { log(`Discord: ${e.message}`); }
      }
    });
    s.on('error', () => {});
    s.on('close', () => {
      if (!connected) return open(index + 1);
      sock = null;
      for (const { reject, t } of waiting.values()) { clearTimeout(t); reject(new Error('Discord disconnected')); }
      waiting.clear();
      channel = null;
      setStatus('offline');
      if (!stopped) timer = setTimeout(open, retry);
    });
  }

  const commands = {
    // Antwortet sofort, die Bestätigung in Discord kann dauern.
    authorize() { authorize().catch(e => log(`Discord: ${e.message}`)); },
    async mute() { setVoice(await rpc('SET_VOICE_SETTINGS', { mute: !voice.mute })); },
    async deaf() { setVoice(await rpc('SET_VOICE_SETTINGS', { deaf: !voice.deaf })); },
    async open({ id }) {
      const target = (load().channels ?? []).find(c => c.id === id);
      if (!target) throw new Error('Unknown channel');
      if (target.type === FORUM) {
        const { guild_id: guild } = await rpc('GET_CHANNEL', { channel_id: id });
        if (![guild, id].every(part => /^\d+$/.test(part))) throw new Error('Unknown channel');
        return void openUrl(`discord://-/channels/${guild}/${id}`);
      }
      if (!VOICE_TYPES.includes(target.type)) return void await rpc('SELECT_TEXT_CHANNEL', { channel_id: id });
      // Nochmal auf den aktuellen Sprachkanal tippen verlässt ihn.
      await rpc('SELECT_VOICE_CHANNEL', { channel_id: channel?.id === id ? null : id, force: true });
      await refreshChannel();
    },
    async guilds() {
      return (await rpc('GET_GUILDS')).guilds.map(g => ({ id: g.id, name: g.name }));
    },
    async channels({ guild }) {
      return (await rpc('GET_CHANNELS', { guild_id: guild })).channels
        .filter(c => CHANNEL_TYPES.includes(c.type)).map(c => ({ id: c.id, name: c.name, type: c.type }));
    },
    pin({ id, name, guild, type }) {
      const list = load().channels ?? [];
      const channels = list.some(c => c.id === id)
        ? list.filter(c => c.id !== id)
        : [...list, { id: String(id), name: String(name), guild: String(guild), type: Number(type) }];
      save({ ...load(), channels });
      changed();
    }
  };

  return {
    state,
    onChange(fn) { listener = fn; },
    start() { open(); },
    stop() { stopped = true; clearTimeout(timer); sock?.destroy(); },
    async run(op, args = {}) {
      if (!Object.hasOwn(commands, op)) throw new Error('Unknown command');
      if (status !== 'ok' && op !== 'pin' && !(op === 'authorize' && sock)) {
        throw new Error(status === 'offline' ? 'Discord is not running' : 'Discord is not connected yet');
      }
      return await commands[op](args) ?? null;
    }
  };
}
