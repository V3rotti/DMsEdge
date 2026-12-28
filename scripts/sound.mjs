// Spielt Sounds über das Modul "Syrinscape Control". Ein eigener Token ist nicht nötig.
export async function playSound({ op, kind, id, level }) {
  const utils = globalThis.syrinscapeControl?.utils;
  if (!utils) throw new Error('Das Modul "Syrinscape Controller" ist nicht aktiv.');
  if (op === 'volume') return utils.setVolume(level / 100, { type: 'global' });
  const name = op === 'stopAll' ? 'stopAll' : `${op}${kind === 'elements' ? 'Element' : 'Mood'}`;
  if (await utils[name](id) === false) throw new Error('Syrinscape hat den Befehl nicht angenommen.');
}

export function parseSoundboard(text) {
  const list = JSON.parse(text);
  const valid = s => typeof s?.name === 'string' && typeof s.group === 'string'
    && ['moods', 'elements'].includes(s.kind) && Number.isInteger(s.id);
  if (!Array.isArray(list) || !list.every(valid)) throw new Error('Das ist keine soundboard.json von DMsEdge.');
  return list.map(({ group, name, kind, id }) => ({ group, name, kind, id }));
}
