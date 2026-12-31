// Exalted Scenes: Stand lesen und Befehle ausführen, nur über dessen öffentliche API.
const ID = 'exalted-scenes';

// Nur Adressen übertragen: eingebettete data:-Bilder würden jeden Stand aufblähen.
export const image = src => src && !src.startsWith('data:') ? new URL(src, window.location.href).href : null;
const api = () => {
  const module = globalThis.game?.modules.get(ID);
  return module?.active === false ? null : module?.api ?? null;
};

// Die Listen klonen alle Szenen, deshalb nur nach Änderungen neu lesen.
let lists = null;
export const forgetExalted = () => { lists = null; };
// Ob Exalted eine pausierte Diashow noch als "slideshow" meldet, ist nicht sicher.
let paused = false;
export const setSlideshowPaused = value => { paused = value; };

function readLists(es) {
  const read = {
    scenes: es.scenes.getAll().map(s => ({ id: s.id, name: s.name, folder: s.folder ?? null, prepared: Boolean(s.preparation),
      thumb: image(s.background), video: s.bgType === 'video' })),
    folders: es.folders.getAll('scene').map(f => ({ id: f.id, name: f.name })),
    slideshows: es.slideshows.getAll().map(s => ({ id: s.id, name: s.name }))
  };
  // Vor dem Start von Exalted sind die Listen leer, das darf nicht hängen bleiben.
  if (read.scenes.length) lists = read;
  return read;
}

export function exaltedState() {
  const es = api();
  if (!es) return null;
  try {
    return {
      ...(lists ?? readLists(es)),
      live: es.broadcast.getActiveSceneId() ?? null,
      mode: paused ? 'slideshow' : es.broadcast.getState()?.mode ?? null
    };
  } catch (e) {
    console.warn('dmsedge | Exalted Scenes', e);
    return null;
  }
}

// Exalted meldet Fehler als { success: false }, ohne zu werfen.
async function run(action, nowPaused) {
  const es = api();
  if (!es) throw new Error('Exalted Scenes is not available');
  const result = await action(es);
  if (result?.success === false) throw new Error(result.error || 'Exalted Scenes refused the command');
  if (nowPaused !== undefined) paused = nowPaused;
}

export const exaltedCommands = {
  exaltedShow: ({ id }) => run(es => es.broadcast.scene(id)),
  exaltedStop: () => run(es => es.broadcast.stop()),
  slideshowPlay: ({ id }) => run(es => es.slideshows.play(id), false),
  slideshowPause: () => run(es => es.slideshows.pause(), true),
  slideshowResume: () => run(es => es.slideshows.resume(), false),
  slideshowNext: () => run(es => es.slideshows.next()),
  slideshowPrevious: () => run(es => es.slideshows.previous()),
  slideshowStop: () => run(es => es.slideshows.stop(), false),
  sequenceNext: () => run(es => es.sequences.next()),
  sequencePrevious: () => run(es => es.sequences.previous()),
  sequenceStop: () => run(es => es.sequences.stop())
};
