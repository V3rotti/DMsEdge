// Oberfläche. Läuft im Kontext von Foundry und zeichnet in das Fenster "win".
import { icon, soundIcon, groupIcon } from './icons.mjs';

const PAGE = `<nav><strong>DMsEdge</strong>
  <button data-tab="overview" data-icon="overview" class="on">Overview</button><button data-tab="combat" data-icon="combat">Combat</button>
  <button data-tab="sound" data-icon="audio">Audio</button><button data-tab="scenes" data-icon="scenes">Scenes</button><button data-tab="exalted" data-icon="exalted">Exalted</button>
  <span id="status"></span><button id="pageNext" data-icon="forward" title="Next iCUE page" aria-label="Next iCUE page"></button><button id="full" data-icon="full">Fullscreen</button></nav>
<main>
  <section id="overview" class="on">
    <div class="side discord-quick" data-dc>
      <button id="qMute"></button><button id="qDeaf"></button>
      <button id="dcConnect" data-icon="link" class="primary" title="Connect Discord" hidden>Connect</button></div>
    <div class="overview-main">
    <div class="cards" id="members"></div>
    <div class="dock">
      <div class="tile turn">
        <button id="quickPrevious" data-icon="previous" title="Previous turn" aria-label="Previous turn"></button>
        <div class="turnInfo"><small id="turnRound">Combat</small><div id="turnFaces"></div></div>
        <button id="quickRollNPC" data-icon="dice">Roll NPCs</button><button id="quickRollAll" data-icon="dice">Roll all</button>
        <button id="quickStart" data-icon="play" class="primary">Start</button>
        <button id="quickNext" data-icon="next" class="primary">Next turn</button></div>
      <div class="tile quick"><div id="nowPlaying"><small>Now playing</small><strong id="nowMood">–</strong></div>
        <button data-sound="stopAll" data-icon="stop" class="danger">Stop all</button>
        <button data-sound="volDown" data-icon="quieter">Quieter</button><button data-sound="volUp" data-icon="louder">Louder</button></div>
      <div class="tile scene"><small>Foundry scene</small><strong id="activeScene">–</strong>
        <small>Exalted scene</small><strong id="liveExalted">–</strong></div>
    </div>
    </div>
  </section>
  <section id="sound">
    <div class="board" id="sounds"></div>
    <div class="side">
      <button data-sound="stopAll" data-icon="stop" class="danger">Stop all</button>
      <button data-sound="volUp" data-icon="louder">Louder</button><button data-sound="volDown" data-icon="quieter">Quieter</button>
      <button id="stopMode" data-icon="stopOne" aria-pressed="false">Stop single</button></div>
  </section>
  <section id="combat">
    <div class="side">
      <button id="rollAll" data-icon="dice">Roll all</button><button id="rollNPC" data-icon="dice">Roll NPCs</button>
      <button id="previousTurn" data-icon="previous">Previous</button><button id="previousRound" data-icon="round">Previous round</button>
      <button id="endCombat" data-icon="stop" class="danger">End combat</button></div>
    <div class="carousel" id="combatants"></div>
    <div class="side"><div id="round"></div>
      <button id="startCombat" data-icon="play">Start combat</button><button id="nextTurn" data-icon="next" class="primary">Next turn</button>
      <button id="nextRound" data-icon="round">Next round</button>
      <button id="hideTurn"></button><button id="defeatTurn"></button></div>
  </section>
  <section id="scenes"><div class="grid" id="sceneList"></div></section>
  <section id="exalted">
    <div class="side wide" id="esGroups"></div><div class="grid" id="esScenes"></div>
    <div class="stagehand" id="stagehand" hidden></div>
    <div class="side wide" id="esControls"></div>
  </section>
</main>
<dialog id="effect"><header><strong id="fxTitle"></strong><button id="fxClose" data-icon="check">Done</button></header>
  <small id="fxSource"></small><div id="fxText"></div></dialog>
<dialog id="conditions"><header><strong id="condTitle"></strong><button id="condClose" data-icon="check">Done</button></header>
  <div class="grid" id="condList"></div></dialog>
<div id="toast" role="alert"></div>`;

export function mount(win, adapter) {
  const doc = win.document;
  doc.title = 'DMsEdge';
  if (adapter.css) {
    doc.head.innerHTML = '<meta charset="utf-8"><title>DMsEdge</title>';
    doc.head.append(Object.assign(doc.createElement('link'), { rel: 'stylesheet', href: adapter.css }));
  }
  doc.body.innerHTML = PAGE;
  const iconSpan = name => el('span', { className: 'ic', innerHTML: icon(name) });
  const emoji = text => el('span', { className: 'emoji', textContent: text });
  doc.querySelectorAll('[data-icon]').forEach(b => b.prepend(iconSpan(b.dataset.icon)));

  const $ = id => doc.getElementById(id);
  let state = null;
  let sounds = [];
  const SOUND_ROWS = 7;
  let stopMode = false;
  let condTarget = null;
  let armedScene = null;
  let armTimer;
  let toastTimer;
  let shownTurn = null;
  let sceneFolder = null;
  let dc = null;
  let esGroup = null;
  let esArmed = null;
  let esTimer;
  let esShown = null;
  let combatShown = null;
  let turnShown = null;
  let endArmed = null;
  const brokenImages = new Set();

  // Nur textContent: Namen aus Foundry werden nie als HTML gedeutet.
  function el(tag, props = {}, ...children) {
    const node = Object.assign(doc.createElement(tag), props);
    node.append(...children.filter(c => c !== null && c !== undefined && c !== false));
    return node;
  }
  const empty = text => el('p', { className: 'empty', textContent: text });

  function toast(text) {
    // Ein offener Dialog liegt über allem, die Meldung muss dann in ihm stehen.
    (doc.querySelector('dialog[open]') ?? doc.body).append($('toast'));
    $('toast').textContent = text;
    $('toast').classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('on'), 4000);
  }
  const guard = async action => { try { await action(); } catch (e) { console.error('dmsedge', e); toast(e.message); } };
  const command = (op, args) => guard(() => adapter.command(op, args));

  // --- Szenenkacheln ---
  // Die Bildelemente bleiben erhalten, sonst wird bei jedem Antippen neu geladen.
  const thumbs = new Map();
  function thumbnail(key, src, video) {
    if (!src || brokenImages.has(src)) return null;
    let node = thumbs.get(key);
    if (node?.getAttribute('src') !== src) {
      node = el(video ? 'video' : 'img', video ? { muted: true, preload: 'metadata' } : { alt: '', loading: 'lazy' });
      node.onerror = () => { brokenImages.add(src); node.closest('.shot')?.classList.remove('shot'); node.remove(); };
      node.setAttribute('src', src);
      thumbs.set(key, node);
    }
    return node;
  }
  // Mit Bild liegt der Name darauf, ohne Bild steht ein Symbol davor.
  function sceneTile({ key, src, video, symbol, label, className = '', waiting, onclick }) {
    const picture = thumbnail(key, src, video);
    return el('button', { className: [className, picture && 'shot', waiting && 'waiting'].filter(Boolean).join(' '), onclick },
      picture ?? iconSpan(waiting ? 'check' : symbol), el('span', { className: 'caption', textContent: label }));
  }

  // --- Sounds ---
  const soundKey = s => `${s.kind}:${s.id}`;
  // Ohne Foundry weiß nur diese Oberfläche, was sie selbst gestartet hat.
  let startedHere = null;
  function play(s) {
    guard(async () => {
      await adapter.sound({ op: stopMode ? 'stop' : 'play', kind: s.kind, id: s.id });
      if (s.kind !== 'moods') return;
      startedHere = stopMode ? null : s.id;
      renderNowPlaying();
    });
  }
  function renderNowPlaying() {
    const playing = state?.music ?? (startedHere === null ? [] : [{ id: startedHere }]);
    const names = playing.map(mood => {
      const known = sounds.find(s => s.kind === 'moods' && s.id === mood.id);
      return known ? `${soundIcon(known)} ${known.name}` : mood.name ?? `Mood ${mood.id}`;
    });
    $('nowMood').textContent = names.join(', ') || '–';
  }
  function picker() {
    const input = el('input', { type: 'file', accept: '.json' });
    input.onchange = () => guard(async () => {
      await adapter.saveSounds(await input.files[0].text());
      loadSounds();
    });
    if (!adapter.saveSounds) return sounds.length ? null : empty('No sounds yet. Run the Stream Deck import on the PC.');
    return el('div', { className: 'picker' },
      sounds.length ? 'Reload soundboard:' : 'No sounds yet. Choose your soundboard.json:', input);
  }
  function renderSounds() {
    // Alle Soundsets nebeneinander: je SOUND_ROWS Sounds eine Spalte.
    const sets = new Map();
    for (const s of sounds) sets.set(s.group, [...(sets.get(s.group) ?? []), s]);
    $('sounds').replaceChildren(...[...sets].map(([name, list]) => {
      const columns = Math.ceil(list.length / SOUND_ROWS);
      const set = el('div', { className: 'set' },
        el('h3', {}, emoji(groupIcon(name)), name),
        el('div', {}, ...list.map(s => el('button', { onclick: () => play(s) }, emoji(soundIcon(s)), el('span', {}, s.name)))));
      set.style.flexGrow = columns;
      set.style.setProperty('--columns', columns);
      set.style.setProperty('--rows', SOUND_ROWS);
      return set;
    }), ...[picker()].filter(Boolean));
    renderNowPlaying();
  }
  function loadSounds() {
    guard(() => { sounds = adapter.sounds(); });
    renderSounds();
  }
  function changeVolume(step) {
    guard(async () => {
      const percent = await adapter.sound({ op: 'volume', step });
      toast(percent === null || percent === undefined ? 'Volume changed' : `Volume ${percent} %`);
    });
  }

  // --- Anzeige ---
  const hpText = hp => hp ? `${hp.value}${hp.temp ? `+${hp.temp}` : ''} / ${hp.max}` : '–';
  const stat = (label, value) => el('div', {}, el('small', { textContent: label }), String(value ?? '–'));

  function portrait(a) {
    const initials = el('span', { className: 'initials', textContent: a.name.replace(/\(.*?\)/g, '').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('') });
    const box = el('div', { className: 'portrait' }, initials);
    if (a.img && !brokenImages.has(a.img)) {
      box.append(el('img', { src: a.img, alt: '', onload: () => initials.remove(), onerror: e => { brokenImages.add(a.img); e.target.remove(); } }));
    }
    box.append(el('span', { className: 'ac' }, el('small', { textContent: 'AC' }), String(a.ac ?? '–')));
    return box;
  }
  const slotRow = s => el('span', { className: 'slot' }, `${s.level} `,
    el('b', { textContent: '●'.repeat(Math.max(0, Math.min(s.value, s.max))) + '○'.repeat(Math.max(0, s.max - s.value)) }));

  // Einmal antippen zeigt den Zustand, zweimal entfernt ihn.
  const DOUBLE_TAP = 400;
  let tap = null;
  function tapCondition(uuid, status) {
    const key = `${uuid} ${status.id}`;
    // Der Zeitgeber des eigenen Fensters: das Foundry-Hauptfenster wird verdeckt gebremst.
    win.clearTimeout(tap?.timer);
    if (tap?.key === key) {
      tap = null;
      return guard(async () => {
        const result = await adapter.command('removeCondition', { uuid, statusId: status.id });
        // Mit einem Zaubereffekt können weitere Zustände verschwinden, deshalb nennen.
        const also = (result?.removed ?? []).filter(name => name !== status.name);
        toast(`${status.name} removed${also.length ? ` (${also.join(', ')})` : ''}`);
      });
    }
    tap = { key, timer: win.setTimeout(() => { tap = null; showCondition(uuid, status); }, DOUBLE_TAP) };
  }
  function showCondition(uuid, status) {
    guard(async () => {
      const info = await adapter.command('conditionInfo', { uuid, statusId: status.id });
      $('fxTitle').replaceChildren(...[statusImage(status), info.name].filter(Boolean));
      $('fxSource').textContent = info.sources.length ? `From: ${info.sources.join(', ')}` : '';
      $('fxText').textContent = info.text || 'No description in Foundry.';
      $('effect').showModal();
      $('fxText').scrollTop = 0;
    });
  }
  const statusImage = st => st.img && !brokenImages.has(st.img)
    ? el('img', { className: 'status', src: st.img, alt: '', onerror: e => { brokenImages.add(st.img); e.target.replaceWith(st.name); } })
    : null;
  function conditionIcons(a) {
    const active = (a.conditions ?? []).map(id => state.statuses.find(s => s.id === id)).filter(Boolean);
    if (!active.length) return null;
    return el('span', { className: 'cond' }, ...active.map(st => el('span', {
      className: 'condIcon', title: st.name,
      onclick: e => { e.stopPropagation(); tapCondition(a.uuid, st); }
    }, statusImage(st) ?? st.name)));
  }

  function memberCard(a) {
    const pct = a.hp?.max ? Math.max(0, Math.min(100, a.hp.value / a.hp.max * 100)) : 0;
    const fill = el('i', { className: pct <= 33 ? 'low' : '' });
    fill.style.width = `${pct}%`;
    return el('button', { className: 'card', onclick: () => openConditions(a.uuid) },
      el('div', { className: 'head' }, portrait(a),
        el('div', { className: 'who' },
          el('span', { className: 'name', textContent: a.name }),
          el('span', { className: 'classes', textContent: a.classes ?? '' }),
          a.form ? el('small', { className: 'form', textContent: `🐾 ${a.form}`, title: 'Wild Shape' }) : el('small', { textContent: a.species ?? '' }),
          el('span', { className: `hp${pct <= 33 ? ' low' : ''}` }, a.hp ? `${a.hp.value}/${a.hp.max}` : '–',
            a.hp?.temp ? el('em', { textContent: ` +${a.hp.temp}` }) : null),
          el('div', { className: 'bar' }, fill))),
      el('div', { className: 'passives' },
        stat('Perception', a.passive), stat('Insight', a.insight), stat('Investig.', a.investigation)),
      el('div', { className: 'magic' },
        a.spellDc ? el('span', { className: 'dc', textContent: `DC ${a.spellDc}` }) : null,
        ...a.slots.map(slotRow)),
      conditionIcons(a));
  }

  const OFFLINE = { statuses: [], party: [], scenes: [], combat: null };
  function renderOverview() {
    $('members').replaceChildren(...(state.party.length ? state.party.map(memberCard)
      : [empty(state === OFFLINE ? 'Foundry is not connected. Sounds still work.' : 'No assigned character is here tonight.')]));
    renderTurn();
    $('activeScene').textContent = state.scenes.find(s => s.active)?.name ?? '–';
    $('liveExalted').textContent = state.exalted?.scenes.find(s => s.id === state.exalted.live)?.name ?? '–';
    renderNowPlaying();
  }

  const unrolled = list => list.filter(c => c.initiative === null || c.initiative === undefined).length;
  // Verkleinerte Fassung des Kampf-Reiters: wer ist dran, wer kommt danach, und die passenden Knöpfe.
  function renderTurn() {
    const combat = state.combat;
    const list = combat?.combatants ?? [];
    const started = Boolean(combat?.started);
    const open = unrolled(list);
    const at = started ? list.findIndex(c => c.current) : -1;
    const next = at < 0 ? null : [...list.slice(at + 1), ...list.slice(0, at + 1)].find(c => !c.defeated);
    $('turnRound').textContent = [started ? `Round ${combat.round}` : 'Combat', open && `${open} without initiative`].filter(Boolean).join(' · ');
    for (const [id, show] of [['quickPrevious', started], ['quickNext', started], ['quickStart', combat && !started && list.length > 0],
      ['quickRollAll', open > 0], ['quickRollNPC', open > 0]]) $(id).hidden = !show;
    const key = JSON.stringify([list[at] ?? null, next ?? null, started, list.length]);
    if (key === turnShown) return;
    turnShown = key;
    const face = (c, label, className) => el('button', { className: `face ${className}`, onclick: () => c.uuid && openConditions(c.uuid) },
      portrait(c), el('span', {}, el('small', { textContent: label }), el('strong', { textContent: c.name }),
        el('span', { textContent: c.hp ? hpText(c.hp) : '' })));
    $('turnFaces').replaceChildren(...(list[at]
      ? [face(list[at], 'Now', 'now'), next ? face(next, 'Up next', 'soon') : null].filter(Boolean)
      : [el('strong', { textContent: list.length ? `${list.length} combatants` : 'No combat' })]));
  }

  // Der Kämpfer am Zug steht in der Mitte, davor die vergangenen Züge, danach die kommenden.
  function renderCombat() {
    const combat = state.combat;
    const list = combat?.combatants ?? [];
    const started = Boolean(combat?.started);
    const turn = started ? list.findIndex(c => c.current) : -1;
    const now = list[turn];
    $('round').textContent = started ? `Round ${combat.round}` : '';
    for (const id of ['nextTurn', 'previousTurn', 'nextRound', 'previousRound']) $(id).disabled = !started;
    $('startCombat').disabled = !combat || started;
    $('startCombat').hidden = started;
    $('endCombat').disabled = !combat;
    for (const id of ['rollAll', 'rollNPC']) $(id).disabled = !unrolled(list);
    if (!combat) disarmEnd();
    for (const [id, op, symbol, label] of [['hideTurn', 'toggleHidden', 'hide', now?.hidden ? 'Reveal' : 'Hide'],
      ['defeatTurn', 'toggleDefeated', 'stopOne', now?.defeated ? 'Revive' : 'Defeated']]) {
      $(id).replaceChildren(iconSpan(symbol), label);
      $(id).disabled = !now;
      $(id).onclick = () => command(op, { id: now.id });
    }
    // Nur bei Änderungen neu bauen, sonst verschwinden Symbole zwischen zwei Tipps.
    const key = JSON.stringify([combat, state.statuses.filter(s => s.img?.startsWith('data:')).length, state === OFFLINE]);
    if (key === combatShown) return;
    combatShown = key;
    const first = turn < 0 ? 0 : (turn - Math.floor((list.length - 1) / 2) + list.length) % list.length;
    const order = list.map((_, k) => (first + k) % list.length);
    const nodes = order.flatMap((index, k) => [
      // Die Rundengrenze liegt vor dem ersten Zug der Reihenfolge.
      started && index === 0 && k > 0
        ? el('span', { className: 'newRound' }, `Round ${combat.round + (k > order.indexOf(turn) ? 1 : 0)}`) : null,
      fighterCard(list[index])
    ]).filter(Boolean);
    $('combatants').replaceChildren(...(nodes.length ? nodes : [empty('No active combat.')]));
    // Nach dem Neubau wieder auf den Zug rücken.
    shownTurn = null;
    scrollToTurn();
  }
  function fighterCard(c) {
    const pct = c.hp?.max ? Math.max(0, Math.min(100, c.hp.value / c.hp.max * 100)) : 0;
    const fill = el('i', { className: pct <= 33 ? 'low' : '' });
    fill.style.height = `${pct}%`;
    const face = portrait({ ...c, ac: c.ac ?? null });
    const rolled = c.initiative !== null && c.initiative !== undefined;
    face.append(rolled ? el('span', { className: 'init' }, String(c.initiative)) : el('span', { className: 'noInit' }, iconSpan('dice'), 'Not rolled'),
      ...(c.hp ? [el('span', { className: 'life' }, fill)] : []));
    return el('button', {
      className: ['fighter', c.current && 'current', c.defeated && 'defeated', c.hidden && 'hiddenFighter'].filter(Boolean).join(' '),
      onclick: () => c.uuid && openConditions(c.uuid)
    }, face,
    el('span', { className: 'name', textContent: c.name }),
    el('span', { className: `hp${c.hp && pct <= 33 ? ' low' : ''}`, textContent: hpText(c.hp) }),
    conditionIcons(c) ?? el('span', { className: 'cond' }));
  }
  function disarmEnd() {
    win.clearTimeout(endArmed);
    endArmed = null;
    $('endCombat').replaceChildren(iconSpan('stop'), 'End combat');
  }
  // Zweimal tippen, damit der Kampf nicht aus Versehen weg ist.
  $('endCombat').onclick = () => {
    if (endArmed) {
      disarmEnd();
      return command('endCombat');
    }
    $('endCombat').replaceChildren(iconSpan('stop'), 'Tap again');
    endArmed = win.setTimeout(disarmEnd, 3000);
  };
  // Nur beim Zugwechsel scrollen, sonst springt die Liste beim Blättern zurück.
  function scrollToTurn() {
    const current = state?.combat?.combatants.find(c => c.current)?.id ?? null;
    const row = $('combatants').querySelector('.current');
    if (current === shownTurn || !row?.offsetParent) return;
    shownTurn = current;
    row.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  let scenesShown = null;
  // Ordner und Szenen wie in Foundry: je Ordner alphabetisch oder in der Reihenfolge von Hand.
  const inOrder = mode => (a, b) => mode === 'm' ? a.sort - b.sort : a.name.localeCompare(b.name);
  function renderScenes() {
    const folders = state.folders ?? [];
    const byId = new Map(folders.map(f => [f.id, f]));
    const current = byId.get(sceneFolder) ?? null;
    const here = item => (byId.has(item) ? item : null) === (current?.id ?? null);
    const key = JSON.stringify([state.scenes, folders, armedScene, current?.id]);
    if (key === scenesShown) return;
    scenesShown = key;
    const tile = sc => {
      const waiting = sc.id === armedScene;
      return sceneTile({
      key: `foundry:${sc.id}`, src: sc.thumb, symbol: 'scenes', waiting,
      label: waiting ? `Activate? ${sc.name}` : sc.name,
      className: sc.active ? 'on' : '',
      // Zweimal tippen, damit die Spieler nicht versehentlich die Szene wechseln.
      onclick: () => {
        const confirmed = armedScene === sc.id;
        clearTimeout(armTimer);
        armedScene = confirmed ? null : sc.id;
        if (confirmed) command('activateScene', { id: sc.id });
        else armTimer = setTimeout(() => { armedScene = null; renderScenes(); }, 3000);
        renderScenes();
      }
      });
    };
    const open = id => { sceneFolder = id; renderScenes(); };
    // Ordner auf dem Weg zur aktiven Szene sind markiert.
    const active = new Set();
    for (let f = byId.get(state.scenes.find(s => s.active)?.folder); f && !active.has(f.id); f = byId.get(f.parent)) active.add(f.id);
    const folderTile = f => el('button', { className: active.has(f.id) ? 'folder on' : 'folder', onclick: () => open(f.id) },
      iconSpan('folder'), el('span', { className: 'caption', textContent: f.name }));
    const back = current && el('button', { className: 'folder', onclick: () => open(current.parent) },
      iconSpan('previous'), el('span', { className: 'caption', textContent: byId.get(current.parent)?.name ?? 'All scenes' }));
    const tiles = [
      ...folders.filter(f => here(f.parent)).sort(inOrder(current?.sorting)).map(folderTile),
      ...state.scenes.filter(s => here(s.folder)).sort(inOrder(current?.sorting)).map(tile)
    ];
    $('sceneList').replaceChildren(...(back ? [back] : []), ...(tiles.length ? tiles : [empty('No scenes.')]));
  }

  // Zweimal tippen, weil die Spieler das sofort sehen.
  function armed(key, label, action, { className = '', symbol = 'exalted', thumb, video } = {}) {
    const waiting = esArmed === key;
    return sceneTile({
      key, src: thumb, video, symbol, waiting, className,
      label: waiting ? `Show? ${label}` : label,
      onclick: () => {
        const confirmed = esArmed === key;
        clearTimeout(esTimer);
        esArmed = confirmed ? null : key;
        if (confirmed) action();
        else esTimer = setTimeout(() => { esArmed = null; renderExalted(); }, 3000);
        renderExalted();
      }
    });
  }
  function renderStagehand() {
    const sh = state.exalted?.stagehand;
    $('stagehand').hidden = !sh;
    if (!sh) return;
    const button = (label, symbol, op, args, className = '') => el('button', { className, onclick: () => command(op, args) },
      symbol ? iconSpan(symbol) : null, el('span', { className: 'clamp', textContent: label }));
    const heading = text => el('h3', { textContent: text });
    $('stagehand').replaceChildren(...[
      heading(sh.scene ? `Stagehand · ${sh.scene}` : 'Stagehand'),
      sh.battle === 'active' ? button('Back to the scene', 'previous', 'stagehandBattle', {}, 'primary') : null,
      sh.sceneId && sh.battle !== 'active' ? Object.assign(button('To battle', 'combat', 'stagehandBattle'), { disabled: !sh.battle, title: sh.battle ? '' : 'No battlemap linked' }) : null,
      sh.alternate === null ? null : button('Alternate picture', 'scenes', 'stagehandAlternate', {}, sh.alternate ? 'on' : ''),
      sh.missing ? button(`Add party to scene (${sh.missing})`, 'overview', 'stagehandAddParty') : null,
      sh.party.length ? heading("Who's here tonight") : null,
      sh.party.length ? el('div', { className: 'pairs' }, ...sh.party.map(p => button(p.name, p.present ? 'check' : 'hide', 'stagehandAbsent', { id: p.id }, p.present ? 'on' : 'off'))) : null,
      sh.points.length ? heading('Points of interest') : null,
      ...sh.points.map(p => button(p.label, p.revealed ? 'check' : 'hide', 'stagehandPoint', { id: p.id }, p.revealed ? 'on' : 'off'))
    ].filter(Boolean));
  }

  function renderExalted() {
    const es = state.exalted;
    // Nur bei eigenen Änderungen neu bauen, sonst verschwinden Tasten mitten im Antippen.
    const key = JSON.stringify([es ?? null, esGroup, esArmed, state === OFFLINE]);
    if (key === esShown) return;
    esShown = key;
    renderStagehand();
    if (!es) {
      $('esGroups').replaceChildren();
      $('esControls').replaceChildren();
      $('esScenes').replaceChildren(empty(state === OFFLINE ? 'Foundry is not connected.'
        : 'Exalted Scenes is not available. Update the DMsEdge module or enable Exalted Scenes.'));
      return;
    }
    const known = new Set(es.folders.map(f => f.id));
    const groups = [
      { id: 'prepared', name: 'Prepared', match: s => s.prepared },
      ...es.folders.map(f => ({ id: f.id, name: f.name, match: s => s.folder === f.id })),
      { id: 'root', name: 'No folder', match: s => !known.has(s.folder) }
    ].filter(g => es.scenes.some(g.match));
    const group = groups.find(g => g.id === esGroup) ?? groups[0];
    $('esGroups').replaceChildren(...groups.map(g => el('button', {
      className: g === group ? 'on' : '',
      onclick: () => { esGroup = g.id; renderExalted(); }
    }, iconSpan(g.id === 'prepared' ? 'star' : 'folder'), g.name)));
    const scenes = group ? es.scenes.filter(group.match).sort((a, b) => a.name.localeCompare(b.name)) : [];
    $('esScenes').replaceChildren(...(scenes.length
      ? scenes.map(s => armed(`scene:${s.id}`, s.name, () => command('exaltedShow', { id: s.id }), { className: s.id === es.live ? 'on' : '', thumb: s.thumb, video: s.video }))
      : [empty('No scenes.')]));

    const button = (label, op, name, className = '') => el('button', { className, onclick: () => command(op) }, iconSpan(name), label);
    const controls = [];
    if (es.mode === 'slideshow') {
      controls.push(button('Previous slide', 'slideshowPrevious', 'previous'), button('Next slide', 'slideshowNext', 'next', 'primary'),
        button('Pause', 'slideshowPause', 'pause'), button('Resume', 'slideshowResume', 'play'), button('Stop slideshow', 'slideshowStop', 'stop', 'danger'));
    } else if (es.mode === 'sequence') {
      controls.push(button('Previous step', 'sequencePrevious', 'previous'), button('Next step', 'sequenceNext', 'next', 'primary'),
        button('Stop sequence', 'sequenceStop', 'stop', 'danger'));
    } else {
      controls.push(button('Stop showing', 'exaltedStop', 'hide', 'danger'),
        ...es.slideshows.map(s => armed(`show:${s.id}`, s.name, () => command('slideshowPlay', { id: s.id }), { symbol: 'play' })));
    }
    $('esControls').replaceChildren(...controls);
  }

  function openConditions(uuid) {
    condTarget = uuid;
    $('conditions').showModal();
    renderConditions();
  }
  function renderConditions() {
    if (!$('conditions').open) return;
    const actor = [...state.party, ...(state.combat?.combatants ?? [])].find(a => a.uuid === condTarget);
    if (!actor) return $('conditions').close();
    $('condTitle').textContent = actor.name;
    $('condList').replaceChildren(...state.statuses.map(st => el('button', {
      className: actor.conditions.includes(st.id) ? 'on' : '',
      title: st.name,
      onclick: () => command('toggleCondition', { uuid: actor.uuid, statusId: st.id })
    }, st.img && !brokenImages.has(st.img)
      ? el('img', { className: 'status', src: st.img, alt: '', onerror: e => { brokenImages.add(st.img); e.target.remove(); } })
      : null, el('span', { className: 'clamp', textContent: st.name }))));
  }

  // --- Discord (nur mit Helfer) ---
  const discord = (op, args) => guard(() => adapter.discord(op, args));
  function renderDiscord(next = dc) {
    if (!adapter.discord) return;
    dc = next;
    const ok = dc?.status === 'ok';
    for (const [id, name, on, label, active] of [['qMute', 'mute', dc?.mute, 'Mute', 'Unmute'], ['qDeaf', 'deaf', dc?.deaf, 'Deafen', 'Undeafen']]) {
      const off = ok && on;
      $(id).disabled = !ok;
      $(id).innerHTML = icon(name, off);
      $(id).title = off ? active : label;
      $(id).setAttribute('aria-label', off ? active : label);
      $(id).className = off ? 'danger' : '';
    }
    $('dcConnect').hidden = dc?.status !== 'unauthorized';
  }
  if (adapter.discord) {
    $('qMute').onclick = () => discord('mute');
    $('qDeaf').onclick = () => discord('deaf');
    $('dcConnect').onclick = () => { discord('authorize'); toast('Confirm the request in Discord.'); };
    renderDiscord();
  } else {
    doc.querySelectorAll('[data-dc]').forEach(n => n.remove());
  }

  // --- Bedienung ---
  doc.querySelectorAll('nav [data-tab]').forEach(b => b.onclick = () => {
    doc.querySelectorAll('nav [data-tab], main section').forEach(n => n.classList.remove('on'));
    b.classList.add('on');
    $(b.dataset.tab).classList.add('on');
    scrollToTurn();
  });
  const soundActions = {
    stopAll: () => guard(async () => {
      await adapter.sound({ op: 'stopAll' });
      startedHere = null;
      renderNowPlaying();
    }),
    volUp: () => changeVolume(0.05),
    volDown: () => changeVolume(-0.05)
  };
  doc.querySelectorAll('[data-sound]').forEach(b => b.onclick = soundActions[b.dataset.sound]);
  $('stopMode').onclick = () => { stopMode = !stopMode; $('stopMode').setAttribute('aria-pressed', stopMode); };
  for (const op of ['startCombat', 'nextTurn', 'previousTurn', 'nextRound', 'previousRound', 'rollAll', 'rollNPC']) $(op).onclick = () => command(op);
  for (const [id, op] of [['quickStart', 'startCombat'], ['quickPrevious', 'previousTurn'], ['quickRollAll', 'rollAll'], ['quickRollNPC', 'rollNPC']]) $(id).onclick = () => command(op);
  $('quickNext').onclick = () => command('nextTurn');
  $('condClose').onclick = () => $('conditions').close();
  $('fxClose').onclick = () => $('effect').close();
  // Antippen neben einem Fenster schließt es.
  for (const dialog of [$('conditions'), $('effect')]) {
    dialog.onclick = e => {
      const box = dialog.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) dialog.close();
    };
  }
  $('full').onclick = () => doc.documentElement.requestFullscreen();

  loadSounds();

  function render(next) {
    state = next ?? OFFLINE;
    $('status').textContent = next ? `Foundry: ${next.world}` : 'Foundry: not connected';
    renderOverview();
    renderCombat();
    renderScenes();
    renderExalted();
    renderConditions();
  }
  if (adapter.noFullscreen) $('full').remove();
  if (adapter.nextPage) $('pageNext').onclick = () => guard(() => adapter.nextPage());
  else $('pageNext').remove();
  render(null);

  return {
    render,
    renderDiscord,
    reloadSounds: loadSounds,
    setStatus(text) { $('status').textContent = text; },
    disconnected() {
      $('status').textContent = 'Foundry is reloading or was closed …';
      $('status').style.color = 'var(--accent)';
    }
  };
}
