// Liest den Stand aus Foundry und führt die Befehle des Dashboards aus.
import { exaltedState, exaltedCommands, image } from './exalted.mjs';
import { stagehandState, stagehandCommands, absentActors } from './stagehand.mjs';

// Systemsymbole liegen auf dem Foundry-Server und brauchen dessen Anmeldung. Widget und
// Browserseite haben die nicht, deshalb gehen die kleinen Bilder direkt mit im Stand.
const icons = new Map();
function statusIcon(src) {
  const url = image(src);
  if (!url) return null;
  if (!icons.has(url)) {
    icons.set(url, url);
    fetch(url).then(r => r.ok ? r.blob() : null).then(blob => {
      if (!blob || blob.size > 30000) return;
      const reader = new FileReader();
      reader.onload = () => { icons.set(url, reader.result); Hooks.callAll('dmsedge.iconsReady'); };
      reader.readAsDataURL(blob);
    }).catch(() => { /* Dann bleibt die Adresse. */ });
  }
  return icons.get(url);
}

// Laufende Moods, so wie der Syrinscape Controller sie kennt.
function music() {
  const storage = globalThis.syrinscapeControl?.storage;
  if (!storage?.playingMoods) return null;
  return storage.playingMoods.map(id => ({ id: Number(id), name: storage.soundData?.get(`m:${id}`)?.name ?? null }));
}

function actorData(actor) {
  const a = actor.system?.attributes ?? {};
  return {
    uuid: actor.uuid,
    name: actor.name,
    hp: a.hp ? { value: a.hp.value, max: a.hp.effectiveMax ?? a.hp.max, temp: a.hp.temp || 0 } : null,
    ac: a.ac?.value ?? null,
    passive: actor.system?.skills?.prc?.passive ?? null,
    conditions: [...(actor.statuses ?? [])]
  };
}

// Verwandelte Gestalt eines Charakters, sofern sie gerade als Token in der Szene steht.
// Übrig gebliebene Gestalten ohne Token zählen bewusst nicht.
export function activeForm(actor) {
  for (const scene of [game.scenes.active, globalThis.canvas?.scene]) {
    const token = scene?.tokens.find(t => t.actor?.getFlag('dnd5e', 'isPolymorphed')
      && t.actor.getFlag('dnd5e', 'originalActor') === actor.id);
    if (token) return token.actor;
  }
  return actor;
}

function memberData(actor) {
  const shown = activeForm(actor);
  const sys = shown.system ?? {};
  const own = actor.system ?? {};
  const attr = sys.attributes ?? {};
  const slots = Object.entries(sys.spells ?? {})
    .filter(([, s]) => s?.max > 0)
    .map(([key, s]) => ({ level: key === 'pact' ? 'P' : key.replace('spell', ''), value: s.value, max: s.max }));
  return {
    ...actorData(shown),
    name: actor.name,
    form: shown === actor ? null : (/\(([^()]*)\)\s*$/.exec(shown.name)?.[1] ?? shown.name),
    img: image(shown.img),
    species: own.details?.race?.name ?? null,
    classes: (actor.itemTypes?.class ?? [])
      .map(c => `${c.name} ${c.system.levels}${c.subclass ? ` (${c.subclass.name})` : ''}`).join(' / '),
    insight: sys.skills?.ins?.passive ?? null,
    investigation: sys.skills?.inv?.passive ?? null,
    // Ohne Zauberattribut wäre der SG nur 8 + Übung, also ausblenden.
    spellDc: attr.spellcasting ? (attr.spell?.dc ?? attr.spelldc ?? null) : null,
    slots
  };
}

// Nur Charaktere, die einem Spieler fest zugewiesen sind und laut Stagehand heute da sind.
export function party() {
  const assigned = game.users.filter(u => !u.isGM && u.character).map(u => u.character);
  const absent = absentActors();
  return [...new Set(assigned)].filter(a => !absent.has(a.id)).sort((a, b) => a.name.localeCompare(b.name));
}

function statusList() {
  return Array.isArray(CONFIG.statusEffects)
    ? CONFIG.statusEffects.map(s => [s.id, s])
    : Object.entries(CONFIG.statusEffects);
}

// Beschreibungen sind HTML mit Foundry-Verweisen; das Dashboard zeigt reinen Text.
async function plainText(html, relativeTo) {
  if (!html) return '';
  const editor = globalThis.foundry?.applications?.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
  const rich = editor?.enrichHTML ? await editor.enrichHTML(html, { relativeTo }) : html;
  // DOMParser führt nichts aus. Absätze bekommen vorher ihren Umbruch.
  const marked = rich.replace(/<\/(p|li|h\d|tr|div)>|<br\s*\/?>/gi, '$&\n').replace(/<li[^>]*>/gi, '$&• ');
  return new DOMParser().parseFromString(marked, 'text/html').body.textContent
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

async function findTarget(uuid) {
  const actor = await fromUuid(uuid);
  if (!actor?.toggleStatusEffect) throw new Error('Target not found');
  return actor;
}

async function conditionInfo({ uuid, statusId }) {
  const actor = await findTarget(uuid);
  const status = statusList().map(([id, s]) => ({ ...s, id: s.id ?? id })).find(s => s.id === statusId);
  const name = game.i18n.localize(status?.name ?? status?.label ?? statusId);
  const effects = [...(actor.appliedEffects ?? actor.effects ?? [])].filter(e => e.statuses?.has(statusId));
  // Zuerst der Regeltext des Systems, sonst die Beschreibung des Status.
  const reference = status?.reference ?? CONFIG.DND5E?.conditionTypes?.[statusId]?.reference
    ?? CONFIG.DND5E?.statusEffects?.[statusId]?.reference;
  const page = reference ? await fromUuid(reference) : null;
  const rules = await plainText(page?.text?.content ?? (status?.description && game.i18n.localize(status.description)), page);
  // Dazu, was die Effekte selbst beschreiben, etwa der auslösende Zauber.
  const parts = [rules];
  const sources = [];
  for (const effect of effects) {
    if (effect.name !== name) sources.push(effect.name);
    const text = await plainText(effect.description, effect);
    if (text && !parts.includes(text)) parts.push(effect.name === name ? text : `${effect.name}: ${text}`);
  }
  return { name, sources, text: parts.filter(Boolean).join('\n\n') };
}

async function removeCondition({ uuid, statusId }) {
  const actor = await findTarget(uuid);
  // Erschöpfung ist in dnd5e eine Stufe am Charakter. Den Effekt räumt das System danach selbst weg.
  if (statusId === 'exhaustion' && actor.system?.attributes?.exhaustion) {
    await actor.update({ 'system.attributes.exhaustion': 0 });
    return { removed: [] };
  }
  await actor.toggleStatusEffect(statusId, { active: false });
  // Foundry entfernt damit nur den Status selbst, nicht die Effekte von Zaubern oder Gegenständen.
  const carrying = () => [...(actor.appliedEffects ?? actor.effects ?? [])].filter(e => e.statuses?.has(statusId));
  const removed = [];
  for (const effect of carrying()) {
    // Ein Effekt kann beim Löschen eines anderen schon mit verschwunden sein.
    if (!carrying().includes(effect)) continue;
    // Effekte eines Gegenstands werden nur abgeschaltet, sonst fehlt er am Gegenstand.
    if (effect.parent === actor) await effect.delete();
    else await effect.update({ disabled: true });
    removed.push(effect.name);
  }
  if (actor.statuses?.has(statusId)) throw new Error('Still active. Remove it in Foundry.');
  return { removed };
}

function findCombatant(id) {
  const combatant = activeCombat().combatants.get(id);
  if (!combatant) throw new Error('Combatant not found');
  return combatant;
}

export function snapshot() {
  const combat = game.combat;
  const exalted = exaltedState();
  return {
    world: game.world.title,
    combat: combat && {
      started: combat.started,
      round: combat.round,
      combatants: combat.turns.map(c => ({
        ...(c.actor ? actorData(c.actor) : {}),
        id: c.id,
        img: image(c.actor?.img || c.img),
        current: c.id === combat.combatant?.id,
        defeated: c.isDefeated,
        hidden: c.hidden,
        initiative: c.initiative,
        name: c.name
      }))
    },
    party: party().map(memberData),
    statuses: statusList().map(([id, s]) => ({ id: s.id ?? id, name: game.i18n.localize(s.name ?? s.label ?? id), img: statusIcon(s.img ?? s.icon) })),
    scenes: game.scenes.contents
      .map(s => ({ id: s.id, name: s.name, active: s.active, thumb: image(s.thumb), folder: s.folder?.id ?? null, sort: s.sort }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    folders: (game.folders?.filter(f => f.type === 'Scene') ?? [])
      .map(f => ({ id: f.id, name: f.name, parent: f.folder?.id ?? null, sort: f.sort, sorting: f.sorting })),
    exalted: exalted && { ...exalted, stagehand: stagehandState() },
    music: music()
  };
}

function activeCombat() {
  if (!game.combat) throw new Error('No active combat');
  return game.combat;
}

export const commands = {
  ...exaltedCommands,
  ...stagehandCommands,
  nextTurn: () => activeCombat().nextTurn(),
  previousTurn: () => activeCombat().previousTurn(),
  nextRound: () => activeCombat().nextRound(),
  startCombat: () => activeCombat().startCombat(),
  // Wie die Knöpfe im Tracker: nur wer noch keine Initiative hat, würfelt.
  rollAll: async () => { await activeCombat().rollAll(); },
  rollNPC: async () => { await activeCombat().rollNPC(); },
  previousRound: () => activeCombat().previousRound(),
  // Nicht endCombat(): das fragt in Foundry nach, was man am Edge nicht sieht.
  endCombat: async () => { await activeCombat().delete(); },
  async toggleHidden({ id }) {
    const combatant = findCombatant(id);
    await combatant.update({ hidden: !combatant.hidden });
  },
  async toggleDefeated({ id }) {
    const combatant = findCombatant(id);
    const defeated = !combatant.isDefeated;
    await combatant.update({ defeated });
    // Wie der Tracker in Foundry: dazu das Symbol auf dem Token.
    await combatant.actor?.toggleStatusEffect(CONFIG.specialStatusEffects?.DEFEATED ?? 'dead', { overlay: true, active: defeated });
  },
  async toggleCondition({ uuid, statusId }) {
    await (await findTarget(uuid)).toggleStatusEffect(statusId);
  },
  conditionInfo,
  removeCondition,
  async activateScene({ id }) {
    const scene = game.scenes.get(id);
    if (!scene) throw new Error('Scene not found');
    await scene.activate();
  }
};
