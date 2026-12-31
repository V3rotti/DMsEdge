// Baut den Widget-Ordner widget/dist: ein klassisches Skript statt ES-Modulen.
import fs from 'node:fs';
import os from 'node:os';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const dist = path.join(here, 'dist', 'DMsEdge');
const source = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/^export /gm, '').replace(/^import [\s\S]*?;$/gm, '');

const start = `
  let connection = null;
  let usedKey = null;
  function start() {
    // iCUE stellt Einstellungen als globale Variable bereit.
    const key = typeof dmsedgeKey === 'string' ? dmsedgeKey.trim() : '';
    if (key === usedKey) return;
    usedKey = key;
    connection?.close();
    connection = connectHelper(window, mount, { url: 'ws://127.0.0.1:47800/ui', key, noFullscreen: true });
  }
  icueEvents = { onICUEInitialized: start, onDataUpdated: start };
  if (typeof iCUE_initialized !== 'undefined' && iCUE_initialized) start();
  // Ohne iCUE (Test im Browser) direkt starten.
  if (typeof iCUE === 'undefined') start();
`;

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'resources'), { recursive: true });
fs.writeFileSync(path.join(dist, 'dmsedge.js'), `(() => {\n${source('scripts/icons.mjs')}\n${source('scripts/ui.mjs')}\n${source('scripts/client.mjs')}${start}})();\n`);
fs.copyFileSync(path.join(here, 'template.html'), path.join(dist, 'index.html'));
fs.copyFileSync(path.join(here, 'manifest.json'), path.join(dist, 'manifest.json'));
fs.copyFileSync(path.join(here, 'resources', 'icon.svg'), path.join(dist, 'resources', 'icon.svg'));
fs.copyFileSync(path.join(root, 'style.css'), path.join(dist, 'style.css'));
console.log(`Widget gebaut: ${dist}`);

// Außerhalb von OneDrive packen: dort gelten neue Dateien als Verknüpfungen,
// und icuewidget-cli lässt sie stillschweigend weg.
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dmsedge-'));
const staging = path.join(temp, 'DMsEdge');
for (const file of ['dmsedge.js', 'index.html', 'manifest.json', 'style.css', 'resources/icon.svg']) {
  fs.mkdirSync(path.dirname(path.join(staging, file)), { recursive: true });
  fs.writeFileSync(path.join(staging, file), fs.readFileSync(path.join(dist, file)));
}
const packed = path.join(temp, 'dmsedge.icuewidget');
execSync(`npx -y icuewidget-cli package "${staging}" -o "${packed}"`, { stdio: 'inherit' });
fs.writeFileSync(path.join(here, 'dist', 'dmsedge.icuewidget'), fs.readFileSync(packed));
fs.rmSync(temp, { recursive: true, force: true });
