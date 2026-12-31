// Alles Geheime und Persönliche liegt außerhalb des Projektordners (OneDrive).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const dataDir = process.env.DMSEDGE_DATA
  || path.join(process.env.APPDATA || process.env.HOME, 'DMsEdge');

const file = name => path.join(dataDir, name);

export function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file(name), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw new Error(`${file(name)} ist beschädigt: ${e.message}`);
  }
}

export function writeJson(name, value) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file(name), JSON.stringify(value, null, 2));
}

export function loadConfig() {
  const cfg = readJson('config.json', {});
  cfg.port ??= 47800;
  cfg.syrinscapeToken ??= '';
  // Muss zur Tastenkombination für "nächste Seite" in iCUE passen.
  cfg.pageHotkey ||= 'ctrl+alt+shift+right';
  cfg.pairingKey ||= crypto.randomBytes(9).toString('base64url');
  writeJson('config.json', cfg);
  return cfg;
}
