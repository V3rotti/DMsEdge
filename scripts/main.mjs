import { snapshot, commands } from './data.mjs';
import { playSound, parseSoundboard } from './sound.mjs';
import { mount } from './ui.mjs';

const ID = 'dmsedge';
const OPEN_FLAG = 'dmsedge-open';
let win = null;
let view = null;
let pending = null;
let lastState = null;

Hooks.once('init', () => {
  game.settings.register(ID, 'soundboard', { scope: 'client', config: false, type: String, default: '[]' });
  game.settings.register(ID, 'volume', { scope: 'client', config: false, type: Number, default: 100 });
});

Hooks.on('getSceneControlButtons', controls => {
  if (!game.user.isGM) return;
  controls.tokens.tools.dmsedge = {
    name: 'dmsedge', title: 'DMsEdge öffnen', icon: 'fa-solid fa-table-columns',
    order: 100, button: true, onChange: () => open()
  };
});

Hooks.once('ready', () => {
  if (!game.user.isGM) return;
  game.modules.get(ID).api = { open };
  const events = ['createCombat', 'updateCombat', 'deleteCombat', 'createCombatant', 'updateCombatant', 'deleteCombatant',
    'createActor', 'updateActor', 'deleteActor', 'createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect',
    'createItem', 'updateItem', 'deleteItem', 'createScene', 'updateScene', 'deleteScene',
    'createToken', 'updateToken', 'deleteToken', 'updateActorDelta', 'canvasReady', 'updateUser', 'deleteUser'];
  for (const name of events) Hooks.on(name, refresh);
  window.addEventListener('pagehide', () => view?.disconnected());
  // Nach F5 das noch offene Fenster wieder übernehmen.
  if (sessionStorage.getItem(OPEN_FLAG)) open({ restore: true });
});

function open({ restore = false } = {}) {
  if (view && win && !win.closed) return win.focus();
  win = window.open('', 'dmsedge', 'popup,width=1707,height=520');
  if (!win) {
    const text = restore ? 'DMsEdge bitte über die Schaltfläche neu öffnen.' : 'DMsEdge: Bitte Popups für diese Seite erlauben.';
    return ui.notifications.warn(text);
  }
  sessionStorage.setItem(OPEN_FLAG, '1');
  view = mount(win, {
    css: new URL('../style.css', import.meta.url).href,
    sounds: () => parseSoundboard(game.settings.get(ID, 'soundboard')),
    saveSounds: text => game.settings.set(ID, 'soundboard', JSON.stringify(parseSoundboard(text))),
    volume: () => game.settings.get(ID, 'volume'),
    async sound(cmd) {
      await playSound(cmd);
      if (cmd.op === 'volume') await game.settings.set(ID, 'volume', cmd.level);
    },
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
  clearTimeout(pending);
  pending = setTimeout(() => {
    if (!view || win.closed) return;
    const state = snapshot();
    const json = JSON.stringify(state);
    if (json === lastState) return;
    lastState = json;
    view.render(state);
  }, 100);
}
