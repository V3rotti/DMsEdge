// Stagehand hat keine öffentliche Schnittstelle. Wir laden dieselben Dateien, die Foundry schon
// geladen hat, und rufen ihre Funktionen auf. main.mjs bleibt außen vor, sonst liefen Hooks doppelt.
const ID = 'es-stagehand';
let parts = null;
let loading = false;

export async function loadStagehand(done) {
  if (parts || loading || !game.modules.get(ID)?.active) return;
  const main = document.querySelector(`script[src*="${ID}/scripts/main.mjs"]`)?.src
    ?? new URL(`modules/${ID}/scripts/main.mjs`, document.baseURI).href;
  loading = true;
  try {
    const names = ['constants', 'stage', 'alternate', 'battle', 'cast', 'points'];
    const loaded = await Promise.all(names.map(n => import(new URL(`${n}.mjs`, main).href)));
    parts = Object.fromEntries(names.map((n, i) => [n, loaded[i]]));
    done();
  } catch (e) {
    console.warn('dmsedge | Stagehand', e);
  } finally {
    loading = false;
  }
}

const setting = key => game.settings.get(ID, key);
const exalted = () => game.modules.get('exalted-scenes')?.api;
// Die Ansicht in Foundry kennt auch die Vorschau; bis sie gezeichnet ist, zählt die laufende Szene.
const sceneId = () => parts.stage.currentSceneId() ?? exalted()?.broadcast.getActiveSceneId() ?? null;

// Charaktere, die in Stagehand unter "Who's here tonight" nicht angehakt sind (als Actor-IDs).
export function absentActors() {
  try {
    if (!game.modules.get(ID)?.active) return new Set();
    const absent = new Set(setting('absent'));
    const characters = exalted()?.characters.getAll() ?? [];
    const actorOf = c => c.actorId ?? exalted().characters.get(c.id)?.actorId;
    // Hat ein Charakter mehrere Figuren, reicht eine anwesende.
    const present = new Set(characters.filter(c => !absent.has(c.id)).map(actorOf));
    return new Set(characters.filter(c => absent.has(c.id)).map(actorOf).filter(id => id && !present.has(id)));
  } catch (e) {
    console.warn('dmsedge | Stagehand', e);
    return new Set();
  }
}

export function stagehandState() {
  if (!parts) return null;
  try {
    const { constants, stage, alternate, cast, points } = parts;
    const id = sceneId();
    const absent = new Set(setting('absent'));
    const links = id ? constants.readLinks(id) : {};
    return {
      sceneId: id,
      scene: id ? exalted()?.scenes.get(id)?.name ?? '' : '',
      party: (exalted()?.characters.getAll() ?? []).filter(c => stage.isPartyActor(stage.actorOf(c.id)))
        .map(c => ({ id: c.id, name: c.name, present: !absent.has(c.id) })),
      missing: id ? cast.missingParty().length : 0,
      // null: Die Szene hat kein zweites Bild.
      alternate: id && alternate.alternatePicture(id) ? alternate.isAlternateShown(id) : null,
      battle: setting('battle').active ? 'active' : game.scenes.get(links.battle) ? 'ready' : null,
      points: id ? points.readPoints(id).map(p => ({ id: p.id, label: p.label, revealed: p.revealed })) : []
    };
  } catch (e) {
    console.warn('dmsedge | Stagehand', e);
    return null;
  }
}

// Stagehand liest und schreibt ganze Einstellungen; schnelles Antippen muss nacheinander laufen.
let queue = Promise.resolve();
const queued = action => (...args) => {
  const run = queue.then(() => {
    if (!parts) throw new Error('Stagehand is not available');
    return action(...args);
  });
  queue = run.catch(() => {});
  return run;
};

export const stagehandCommands = {
  stagehandAbsent: queued(async ({ id }) => {
    const absent = setting('absent');
    await game.settings.set(ID, 'absent', absent.includes(id) ? absent.filter(a => a !== id) : [...absent, id]);
  }),
  stagehandAddParty: queued(async () => {
    await parts.cast.addParty();
    // addParty meldet Fehler nur in Foundry.
    if (parts.cast.missingParty().length) throw new Error('Not everyone could be added. Check Foundry.');
  }),
  stagehandAlternate: queued(async () => {
    const id = sceneId();
    if (!id) throw new Error('No scene on stage');
    await parts.constants.saveLinks(id, { showAlternate: !parts.alternate.isAlternateShown(id) });
  }),
  stagehandBattle: queued(async () => {
    if (setting('battle').active) return parts.battle.endBattle();
    const id = parts.stage.currentSceneId();
    if (!id) throw new Error('The scene is not on the Foundry screen yet');
    // Ohne verknüpfte Karte öffnete Stagehand einen Dialog, den man am Edge nicht sieht.
    if (!game.scenes.get(parts.constants.readLinks(id).battle)) throw new Error('No battlemap linked. Use "Battle setup" in Foundry.');
    await parts.battle.startBattle();
  }),
  stagehandPoint: queued(async ({ id }) => {
    const scene = sceneId();
    const point = scene && parts.points.readPoints(scene).find(p => p.id === id);
    if (!point) throw new Error('Point not found');
    await parts.points.changePoint(scene, id, { revealed: !point.revealed });
  })
};
