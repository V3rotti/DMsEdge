import { snapshot, commands } from './data.mjs';
import { playSound, parseSoundboard } from './sound.mjs';
import { mount } from './ui.mjs';
import { createBridge } from './bridge.mjs';
import { forgetExalted, setSlideshowPaused } from './exalted.mjs';
import { loadStagehand } from './stagehand.mjs';

const ID = 'dmsedge';
const OPEN_FLAG = 'dmsedge-open';
let win = null;
let view = null;
let pending = false;
let lastState = null;

const bridge = createBridge({
  settings: () => ({
    enabled: game.user.isGM && game.settings.get(ID, 'helper'),
    key: game.settings.get(ID, 'helperKey'),
    port: 47800
  }),
  snapshot,
  execute(op, args) {
    if (op === 'sound') return playSound(args);
    if (!Object.hasOwn(commands, op)) throw new Error('Unknown command');
    return commands[op](args);
  },
  notify: text => ui.notifications.error(text)
});

Hooks.once('init', () => {
  const reconnect = () => bridge.connect();
  game.settings.register(ID, 'helper', { name: 'Connect to the DMsEdge helper', hint: 'Only on the GM PC that runs the helper (iCUE widget).', scope: 'client', config: true, type: Boolean, default: false, onChange: reconnect });
  game.settings.register(ID, 'helperKey', { name: 'Pairing key', hint: 'Shown at http://127.0.0.1:47800/setup', scope: 'client', config: true, type: String, default: '', onChange: reconnect });
  game.settings.register(ID, 'soundboard', { scope: 'client', config: false, type: String, default: '[]' });
});

Hooks.on('getSceneControlButtons', controls => {
  if (!game.user.isGM) return;
  controls.tokens.tools.dmsedge = {
    name: 'dmsedge', title: 'Open DMsEdge', icon: 'fa-solid fa-table-columns',
    order: 100, button: true, onChange: () => open()
  };
});

Hooks.once('ready', () => {
  if (!game.user.isGM) return;
  game.modules.get(ID).api = { open };
  const events = ['createCombat', 'updateCombat', 'deleteCombat', 'createCombatant', 'updateCombatant', 'deleteCombatant',
    'createActor', 'updateActor', 'deleteActor', 'createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect',
    'createItem', 'updateItem', 'deleteItem', 'createScene', 'updateScene', 'deleteScene', 'createFolder', 'updateFolder', 'deleteFolder',
    'createToken', 'updateToken', 'deleteToken', 'updateActorDelta', 'canvasReady', 'updateUser', 'deleteUser',
    'renderCombatTracker', 'syrinscapeMoodChanged', 'dmsedge.iconsReady'];
  for (const name of events) Hooks.on(name, refresh);
  const changed = () => { forgetExalted(); refresh(); };
  // Namen fest eingetragen: Exalted stellt seine API womöglich erst nach "ready" bereit.
  for (const name of ['sceneCreate', 'sceneUpdate', 'sceneDelete', 'sceneBroadcast', 'broadcastStop', 'castUpdate',
    'slideshowStart', 'slideshowScene', 'slideshowPause', 'slideshowResume', 'slideshowStop',
    'sequenceStart', 'sequenceChange', 'sequenceStop', 'castOnlyStart', 'castOnlyStop',
    'folderCreate', 'folderUpdate', 'folderDelete']) {
    Hooks.on(`exalted-scenes.${name}`, changed);
  }
  Hooks.on('exalted-scenes.slideshowPause', () => setSlideshowPaused(true));
  for (const name of ['slideshowStart', 'slideshowResume', 'slideshowStop']) {
    Hooks.on(`exalted-scenes.${name}`, () => setSlideshowPaused(false));
  }
  // Ebenso kann der erste Stand entstehen, bevor Exalted fertig geladen ist.
  for (const delay of [2000, 5000, 15000]) setTimeout(() => { loadStagehand(refresh); changed(); }, delay);
  for (const name of ['createSetting', 'updateSetting']) {
    Hooks.on(name, setting => {
      if (setting.key?.startsWith('exalted-scenes.')) changed();
      else if (setting.key?.startsWith('es-stagehand.')) refresh();
    });
  }
  // Stagehand liest die Szene aus der Ansicht, die Exalted erst kurz nach dem Hook zeichnet.
  Hooks.on('exalted-scenes.sceneBroadcast', () => setTimeout(refresh, 1000));
  loadStagehand(refresh);
  window.addEventListener('pagehide', () => view?.disconnected());
  bridge.connect();
  // Nach F5 das noch offene Fenster wieder übernehmen.
  if (sessionStorage.getItem(OPEN_FLAG)) open({ restore: true });
});

function open({ restore = false } = {}) {
  if (view && win && !win.closed) return win.focus();
  win = window.open('', 'dmsedge', 'popup,width=1707,height=520');
  if (!win) {
    const text = restore ? 'DMsEdge: please reopen it with the button.' : 'DMsEdge: please allow pop-ups for this page.';
    return ui.notifications.warn(text);
  }
  sessionStorage.setItem(OPEN_FLAG, '1');
  view = mount(win, {
    css: new URL('../style.css', import.meta.url).href,
    sounds: () => parseSoundboard(game.settings.get(ID, 'soundboard')),
    saveSounds: text => game.settings.set(ID, 'soundboard', JSON.stringify(parseSoundboard(text))),
    sound: playSound,
    command: (op, args) => commands[op](args)
  });
  lastState = null;
  refresh();

  const watch = setInterval(() => {
    if (win && !win.closed) return;
    clearInterval(watch);
    sessionStorage.removeItem(OPEN_FLAG);
    view = null;
  }, 1000);
}

function refresh() {
  // Kein setTimeout: Chrome bremst Zeitgeber, sobald das Foundry-Fenster verdeckt ist.
  if (pending) return;
  pending = true;
  queueMicrotask(() => {
    pending = false;
    bridge.push();
    if (!view || win.closed) return;
    const state = snapshot();
    const json = JSON.stringify(state);
    if (json === lastState) return;
    lastState = json;
    view.render(state);
  });
}
