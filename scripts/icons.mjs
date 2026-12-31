// Symbole der Oberfläche: Linien-Symbole für die Bedienung, Bildzeichen für Sounds.
const ICONS = {
  mute: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/>',
  deaf: '<path d="M4 17v-5a8 8 0 0 1 16 0v5"/><path d="M4 14h2a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2 2 2 0 0 1-2-2zM20 14h-2a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2 2 2 0 0 0 2-2z"/>',
  overview: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6"/>',
  combat: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M9.5 17.5 21 6V3h-3L6.5 14.5M11 19l-6-6M8 16l-4 4"/>',
  audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  scenes: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14"/>',
  exalted: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5L5 20"/>',
  dice: '<path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01"/>',
  forward: '<path d="M9 5l7 7-7 7"/>',
  discord: '<path d="M21 12a8 8 0 0 1-11 7l-6 2 2-5a8 8 0 1 1 15-4z"/>',
  full: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
  next: '<path d="m6 5 8 7-8 7zM18 5v14"/>',
  previous: '<path d="m18 5-8 7 8 7zM6 5v14"/>',
  round: '<path d="M21 12a9 9 0 1 1-3-6.700M21 3v5h-5"/>',
  play: '<path d="m7 4 13 8-13 8z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  stopOne: '<circle cx="12" cy="12" r="9"/><rect x="9" y="9" width="6" height="6"/>',
  louder: '<path d="M4 9v6h4l5 4V5L8 9zM16 12h6M19 9v6"/>',
  quieter: '<path d="M4 9v6h4l5 4V5L8 9zM16 12h6"/>',
  hide: '<path d="M3 3l18 18M10 6a10 10 0 0 1 12 6 14 14 0 0 1-3 4M6 8a14 14 0 0 0-4 4s4 6 10 6a10 10 0 0 0 4-1"/>',
  edit: '<path d="M4 20h4L20 8l-4-4L4 16zM14 6l4 4"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  link: '<path d="M9 15 15 9M11 6l2-2a5 5 0 0 1 7 7l-2 2M13 18l-2 2a5 5 0 0 1-7-7l2-2"/>',
  folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  star: '<path d="m12 3 3 6 6 1-4.500 4.500 1 6.500-5.500-3-5.500 3 1-6.500L3 10l6-1z"/>'
};
export const icon = (name, off) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}${off ? '<path d="M3 3l18 18"/>' : ''}</svg>`;

// Erste passende Regel gewinnt, das Genauere steht vorn. Ein "icon" in soundboard.json hat Vorrang.
// \b verhindert Treffer mitten im Wort ("Forest" ist keine Rast, "Knight" keine Nacht).
const RULES = [
  [/dracolich|dragon/, '🐉'], [/death knight|undead|crypt/, '💀'], [/portal/, '🌀'], [/\b(arch)?mage|magic|mythical/, '🧙'],
  [/boss|epic/, '👑'], [/ambush/, '🗡️'], [/chase|followed|hunted/, '🏃'], [/monster|nester/, '👹'],
  [/drum/, '🥁'], [/fight|encounter/, '⚔️'], [/aftermath/, '🩸'], [/tavern/, '🍺'], [/market|crowd|urban|social/, '🏘️'],
  [/campfire|shelter|\brest\b/, '🔥'], [/flood/, '🌊'], [/storm/, '⛈️'], [/horror|haze/, '🌫️'], [/\bnight/, '🌙'],
  [/\bday|calm|peace/, '☀️'], [/\broads?\b/, '🛤️'], [/\bwild|nature|forest|\bwoods?\b/, '🌲'], [/tunnel|underground|ruins|\blair/, '🕳️'],
  [/dark|ominous|tension|something|suspense/, '👁️'], [/street|city|outpost/, '🏚️'], [/jingle|music/, '🎵']
];
export const soundIcon = s => {
  const name = String(s.name ?? '').toLowerCase();
  return s.icon ?? RULES.find(([rule]) => rule.test(name))?.[1] ?? (s.kind === 'elements' ? '🔊' : '🎵');
};
export const groupIcon = group => {
  const name = String(group ?? '').toLowerCase();
  return { ruins: '🏚️', combat: '⚔️', wilds: '🌲', emberwood: '🏘️', syrinscape: '🎵', underground: '🕳️', archiv: '🗄️' }[name]
    ?? (name.includes('level') ? '🗼' : '📁');
};
