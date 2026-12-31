// Liest den Stand aus Foundry und führt die Befehle des Dashboards aus.
import { exaltedState, exaltedCommands } from './exalted.mjs';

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

const image = src => src && !src.startsWith('data:') ? new URL(src, window.location.href).href : null;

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

// Nur Charaktere, die einem Spieler fest zugewiesen sind.
export function party() {
  const assigned = game.users.filter(u => !u.isGM && u.character).map(u => u.character);
  return [...new Set(assigned)].sort((a, b) => a.name.localeCompare(b.name));
}

export function snapshot() {
  const combat = game.combat;
  const statuses = Array.isArray(CONFIG.statusEffects)
    ? CONFIG.statusEffects.map(s => [s.id, s])
    : Object.entries(CONFIG.statusEffects);
  return {
    world: game.world.title,
    combat: combat && {
      started: combat.started,
      round: combat.round,
      combatants: combat.turns.map(c => ({
        ...(c.actor ? actorData(c.actor) : {}),
        id: c.id,
        current: c.id === combat.combatant?.id,
        defeated: c.isDefeated,
        hidden: c.hidden,
        initiative: c.initiative,
        name: c.name
      }))
    },
    party: party().map(memberData),
    statuses: statuses.map(([id, s]) => ({ id: s.id ?? id, name: game.i18n.localize(s.name ?? s.label ?? id), img: image(s.img ?? s.icon) })),
    scenes: game.scenes.contents
      .map(s => ({ id: s.id, name: s.name, active: s.active }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    exalted: exaltedState()
  };
}

function activeCombat() {
  if (!game.combat) throw new Error('No active combat');
  return game.combat;
}

export const commands = {
  ...exaltedCommands,
  nextTurn: () => activeCombat().nextTurn(),
  previousTurn: () => activeCombat().previousTurn(),
  nextRound: () => activeCombat().nextRound(),
  startCombat: () => activeCombat().startCombat(),
  async toggleCondition({ uuid, statusId }) {
    const actor = await fromUuid(uuid);
    if (!actor?.toggleStatusEffect) throw new Error('Target not found');
    await actor.toggleStatusEffect(statusId);
  },
  async activateScene({ id }) {
    const scene = game.scenes.get(id);
    if (!scene) throw new Error('Scene not found');
    await scene.activate();
  }
};
