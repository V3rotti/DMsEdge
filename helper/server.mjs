// DMsEdge-Helfer: verbindet Widget bzw. Browserseite mit Foundry und spielt Sounds,
// wenn Foundry geschlossen ist. Lauscht nur auf diesem PC.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { loadConfig, readJson, writeJson, dataDir } from './config.mjs';
import { createDiscord } from './discord.mjs';
import { pressHotkey, prepareKeys, stopKeys } from './keys.mjs';
import * as syrinscape from './syrinscape.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// Im Repository liegen die gemeinsamen Dateien eine Ebene höher, installiert ebenso.
const root = path.join(here, '..');
const FILES = {
  '/': ['helper/page.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/scripts/icons.mjs': ['scripts/icons.mjs', 'text/javascript'],
  '/scripts/ui.mjs': ['scripts/ui.mjs', 'text/javascript'],
  '/scripts/client.mjs': ['scripts/client.mjs', 'text/javascript']
};
const FOUNDRY_OPS = ['nextTurn', 'previousTurn', 'nextRound', 'startCombat', 'rollAll', 'rollNPC', 'toggleCondition', 'conditionInfo', 'removeCondition', 'activateScene',
  'previousRound', 'endCombat', 'toggleHidden', 'toggleDefeated',
  'stagehandAbsent', 'stagehandAddParty', 'stagehandAlternate', 'stagehandBattle', 'stagehandPoint',
  'exaltedShow', 'exaltedStop', 'slideshowPlay', 'slideshowPause', 'slideshowResume', 'slideshowNext',
  'slideshowPrevious', 'slideshowStop', 'sequenceNext', 'sequencePrevious', 'sequenceStop'];

export function foundryOriginAllowed(origin, extra = []) {
  if (extra.includes(origin)) return true;
  try {
    const u = new URL(origin);
    return u.protocol === 'https:' && u.hostname.endsWith('.forge-vtt.com');
  } catch {
    return false;
  }
}

export function createServer({ config = loadConfig(), sounds = () => readJson('soundboard.json', []), dryRun = false, log = console.log, timeout = 8000, discord = null, press = pressHotkey } = {}) {
  let bridge = null;
  let state = null;
  let nextId = 1;
  const uis = new Set();
  const waiting = new Map();

  const hosts = () => [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`];

  const server = http.createServer((req, res) => {
    // Host-Prüfung gegen DNS-Rebinding.
    if (!hosts().includes(req.headers.host)) return res.writeHead(403).end();
    const url = req.url.split('?')[0];
    const send = (type, body) => {
      res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' });
      res.end(body);
    };
    if (url === '/setup') {
      return send('text/html', `<!doctype html><meta charset="utf-8"><title>DMsEdge setup</title>
<body style="font:20px sans-serif;padding:2em"><h1>DMsEdge</h1>
<p>Pairing key for the Foundry module and the iCUE widget:</p>
<p><code style="font-size:32px;user-select:all">${config.pairingKey}</code></p>
<p>Hotkey for the next dashboard page, to be set in iCUE: <b>${config.pageHotkey}</b></p></body>`);
    }
    if (!Object.hasOwn(FILES, url)) return res.writeHead(404).end();
    const [file, type] = FILES[url];
    fs.readFile(path.join(root, file), (err, data) => err ? res.writeHead(404).end() : send(type, data));
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
  const sendTo = (ws, msg) => ws?.readyState === 1 && ws.send(JSON.stringify(msg));
  const foundryMsg = () => ({ type: 'foundry', connected: !!bridge, state });
  const broadcast = () => uis.forEach(ws => sendTo(ws, foundryMsg()));

  server.on('upgrade', (req, socket, head) => {
    const origin = req.headers.origin || '';
    const own = hosts().some(h => origin === `http://${h}`);
    const isUi = req.url === '/ui';
    const isBridge = req.url === '/foundry' && foundryOriginAllowed(origin, config.foundryOrigins);
    if (!hosts().includes(req.headers.host) || !(isUi || isBridge)) {
      log(`Verbindung abgelehnt: ${req.url} von ${origin || 'unbekannt'}`);
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    // Die eigene Seite braucht keinen Schlüssel. Alles andere (auch das Widget, dessen
    // Herkunft nicht dokumentiert ist) muss sich zuerst mit dem Schlüssel ausweisen.
    wss.handleUpgrade(req, socket, head, ws => {
      if (isUi && own) return onUi(ws);
      const timer = setTimeout(() => ws.close(4001, 'Kein Schlüssel'), 5000);
      ws.on('close', () => clearTimeout(timer));
      ws.once('message', data => {
        clearTimeout(timer);
        const msg = parse(data);
        if (msg?.type !== 'hello' || msg.key !== config.pairingKey) return ws.close(4003, 'Falscher Schlüssel');
        isUi ? onUi(ws) : onBridge(ws);
      });
    });
  });

  const parse = data => { try { return JSON.parse(data); } catch { return null; } };

  function askFoundry(op, args) {
    if (!bridge) return Promise.reject(new Error('Foundry is not connected'));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error('Foundry did not answer')); }, timeout);
      waiting.set(id, { resolve, reject, timer });
      sendTo(bridge, { type: 'command', id, op, args });
    });
  }
  function settle(id, error, result) {
    const entry = waiting.get(id);
    if (!entry) return;
    waiting.delete(id);
    clearTimeout(entry.timer);
    error ? entry.reject(new Error(error)) : entry.resolve(result);
  }

  const discordMsg = () => ({ type: 'discord', state: discord.state() });
  discord?.onChange(() => uis.forEach(ws => sendTo(ws, discordMsg())));

  async function run(msg) {
    if (msg.type === 'page') return dryRun ? null : press(config.pageHotkey);
    if (msg.type === 'discord' && discord) return discord.run(msg.op, msg.args || {});
    if (msg.type === 'command' && FOUNDRY_OPS.includes(msg.op)) return askFoundry(msg.op, msg.args || {});
    if (msg.type !== 'sound') throw new Error('Unknown request');
    const cmd = msg.cmd || {};
    // Immer nur ein Weg: über Foundry, wenn verbunden, sonst direkt zu Syrinscape.
    if (bridge) return askFoundry('sound', cmd);
    await syrinscape.send({ ...cmd, delta: cmd.step }, { token: config.syrinscapeToken, dryRun });
    return null;
  }

  function onUi(ws) {
    uis.add(ws);
    ws.on('close', () => uis.delete(ws));
    let list = [];
    try { list = sounds(); } catch (e) { log(e.message); }
    sendTo(ws, { type: 'init', sounds: list });
    sendTo(ws, foundryMsg());
    if (discord) sendTo(ws, discordMsg());
    ws.on('message', async data => {
      const msg = parse(data);
      if (!msg) return;
      try {
        sendTo(ws, { type: 'reply', id: msg.id, result: await run(msg) });
      } catch (e) {
        sendTo(ws, { type: 'reply', id: msg.id, error: e.message });
      }
    });
  }

  function onBridge(ws) {
    bridge?.close(4000, 'Von neuer Verbindung abgelöst');
    bridge = ws;
    sendTo(ws, { type: 'welcome' });
    broadcast();
    ws.on('message', data => {
      const msg = parse(data);
      if (!msg || ws !== bridge) return;
      if (msg.type === 'state') { state = msg.state; broadcast(); }
      else if (msg.type === 'reply') settle(msg.id, msg.error, msg.result);
    });
    ws.on('close', () => {
      if (ws !== bridge) return;
      bridge = null;
      state = null;
      for (const id of [...waiting.keys()]) settle(id, 'Foundry disconnected');
      broadcast();
    });
  }

  server.stop = () => {
    discord?.stop();
    stopKeys();
    wss.clients.forEach(ws => ws.terminate());
    server.closeAllConnections();
    server.close();
  };
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const dryRun = process.argv.includes('--dry-run');
  // Unsichtbar gestartet gibt es keine Konsole, daher ein Protokoll ohne Schlüssel und Token.
  fs.mkdirSync(dataDir, { recursive: true });
  const logFile = path.join(dataDir, 'helper.log');
  fs.writeFileSync(logFile, '');
  const log = text => { console.log(text); fs.appendFileSync(logFile, `${new Date().toISOString()} ${text}\n`); };
  const discord = dryRun ? null : createDiscord({
    load: () => readJson('discord.json', {}),
    save: value => writeJson('discord.json', value),
    log
  });
  const server = createServer({ config, dryRun, log, discord });
  server.on('error', e => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.log(`Port ${config.port} ist belegt, DMsEdge läuft offenbar schon.`);
    process.exit(0);
  });
  server.listen(config.port, '127.0.0.1', () => {
    log(`Helfer läuft auf http://127.0.0.1:${config.port}${dryRun ? ' (Testlauf)' : ''}`);
    discord?.start();
    if (!dryRun) prepareKeys();
  });
}
