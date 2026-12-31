// Liest die Stream-Deck-Profile (nur lesend) und baut daraus das Soundboard.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig, readJson, writeJson, dataDir } from './config.mjs';

const URL_RE = /^https:\/\/syrinscape\.com\/online\/frontend-api\/(moods|elements)\/(\d+)\/(play|stop)\/\?auth_token=([0-9a-f]+)/i;

const readManifest = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const titleOf = a => (a.States?.find(s => s.Title)?.Title || a.Name || '').replace(/\s+/g, ' ').trim();

function* actionsIn(node, parents = []) {
  if (Array.isArray(node)) {
    for (const v of node) yield* actionsIn(v, parents);
  } else if (node && typeof node === 'object') {
    const isAction = typeof node.UUID === 'string';
    if (isAction) yield { action: node, parents };
    const next = isAction ? [...parents, node] : parents;
    for (const v of Object.values(node)) yield* actionsIn(v, next);
  }
}

export function parseProfiles(profilesDir) {
  const pages = [];
  for (const profile of fs.readdirSync(profilesDir)) {
    const pagesDir = path.join(profilesDir, profile, 'Profiles');
    if (!fs.existsSync(pagesDir)) continue;
    for (const page of fs.readdirSync(pagesDir)) {
      const f = path.join(pagesDir, page, 'manifest.json');
      if (fs.existsSync(f)) pages.push({ id: page.toLowerCase(), manifest: readManifest(f) });
    }
  }

  // Ordnernamen stehen auf der Taste, die den Ordner öffnet.
  const folderNames = new Map();
  for (const { manifest } of pages) {
    for (const { action } of actionsIn(manifest)) {
      const target = action.Settings?.ProfileUUID;
      if (target && titleOf(action)) folderNames.set(target.toLowerCase(), titleOf(action));
    }
  }

  const sounds = new Map();
  let token = '';
  for (const { id, manifest } of pages) {
    const group = folderNames.get(id) || manifest.Name || 'Sonstiges';
    for (const { action, parents } of actionsIn(manifest)) {
      const m = URL_RE.exec(action.Settings?.path?.replace(/^"|"$/g, '') || '');
      if (!m) continue;
      const [, kind, soundId, verb, auth] = m;
      token = auth;
      if (verb !== 'play') continue;
      // Bei Start/Stopp-Tasten trägt die äußere Taste den eigentlichen Namen.
      const outer = parents.find(p => p.UUID.endsWith('keys.logic'));
      const name = titleOf(outer || action) || `${kind} ${soundId}`;
      const key = `${group}|${kind}|${soundId}|${name}`;
      sounds.set(key, { group, name, kind, id: Number(soundId) });
    }
  }
  return { sounds: [...sounds.values()], token };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv.slice(2).find(a => !a.startsWith('--'))
    || path.join(process.env.APPDATA, 'Elgato', 'StreamDeck', 'ProfilesV3');
  const { sounds, token } = parseProfiles(dir);
  if (!sounds.length) {
    console.error('Keine Syrinscape-Tasten gefunden, nichts geändert.');
    process.exit(1);
  }
  const cfg = loadConfig();
  // Ein erneuerter Token darf nicht durch den alten aus dem Stream Deck ersetzt werden.
  if (!cfg.syrinscapeToken || process.argv.includes('--token')) cfg.syrinscapeToken = token;
  writeJson('config.json', cfg);
  // Von Hand gesetzte Symbole überleben einen erneuten Import.
  const icons = new Map(readJson('soundboard.json', []).filter(s => s.icon).map(s => [`${s.kind}:${s.id}`, s.icon]));
  writeJson('soundboard.json', sounds.map(s => ({ ...s, ...(icons.has(`${s.kind}:${s.id}`) && { icon: icons.get(`${s.kind}:${s.id}`) }) })));
  const groups = Object.entries(Object.groupBy(sounds, s => s.group))
    .map(([g, list]) => `  ${g}: ${list.length}`);
  console.log(`${sounds.length} Sounds importiert nach ${dataDir}\n${groups.join('\n')}`);
}
