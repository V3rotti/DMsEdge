// Spielt Sounds über das Modul "Syrinscape Controller". Ein eigener Token ist nicht nötig.
const FORK = 'syrinscape-control';

export async function playSound({ op, kind, id, step }) {
  const utils = globalThis.syrinscapeControl?.utils;
  if (!utils) throw new Error('The "Syrinscape Controller" module is not active.');
  if (op === 'volume') return changeVolume(utils, step);
  const name = op === 'stopAll' ? 'stopAll' : `${op}${kind === 'elements' ? 'Element' : 'Mood'}`;
  if (await utils[name](id) === false) throw new Error('Syrinscape did not accept the command.');
}

// Bewegt denselben Regler wie der Syrinscape-Tab, ohne eigenen Lautstärkewert.
async function changeVolume(utils, step) {
  let own = false;
  try { own = game.settings.get(FORK, 'ownVolume'); } catch { /* Modul ohne eigenen Regler */ }
  const [scope, key] = own ? [FORK, 'volume'] : ['core', 'globalAmbientVolume'];
  const next = Math.round(Math.max(0, Math.min(1, game.settings.get(scope, key) + step)) * 100) / 100;
  if (own) await utils.setVolume(next);
  // Ohne eigenen Regler folgt Syrinscape Foundrys Umgebungslautstärke.
  await game.settings.set(scope, key, next);
  if (own) for (const input of document.querySelectorAll('[name=syrinscapeVolume]')) input.value = next;
  return Math.round(next * 100);
}

export function parseSoundboard(text) {
  const list = JSON.parse(text);
  const valid = s => typeof s?.name === 'string' && typeof s.group === 'string'
    && ['moods', 'elements'].includes(s.kind) && Number.isInteger(s.id);
  if (!Array.isArray(list) || !list.every(valid)) throw new Error('This is not a DMsEdge soundboard.json.');
  return list.map(({ group, name, kind, id, icon }) => ({ group, name, kind, id, ...(typeof icon === 'string' && { icon }) }));
}
