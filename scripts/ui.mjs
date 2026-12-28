// Oberfläche. Läuft im Kontext von Foundry und zeichnet in das Fenster "win".

const PAGE = css => `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>DMsEdge</title>
<link rel="stylesheet" href="${css}"></head><body>
<nav><strong>DMsEdge</strong>
  <button data-tab="overview" class="on">Übersicht</button><button data-tab="combat">Kampf</button>
  <button data-tab="sound">Audio</button><button data-tab="scenes">Szenen</button>
  <span id="status"></span><button id="full">Vollbild</button></nav>
<main>
  <section id="overview" class="on">
    <div class="cards" id="members"></div>
    <div class="dock">
      <div class="tile turn">
        <div><small id="turnRound">Kampf</small><strong id="turnNow">–</strong><span id="turnNext"></span></div>
        <button id="quickNext" class="primary">Nächster Zug</button></div>
      <div class="tile quick"><div id="quickSounds"></div>
        <button data-sound="stopAll" class="danger">Alles stoppen</button>
        <button data-sound="volDown">Leiser</button><button data-sound="volUp">Lauter</button></div>
      <div class="tile scene"><small>Aktive Szene</small><strong id="activeScene">–</strong></div>
    </div>
  </section>
  <section id="sound">
    <div class="side" id="groups"></div><div class="grid" id="sounds"></div>
    <div class="side">
      <button data-sound="stopAll" class="danger">Alles stoppen</button>
      <button data-sound="volUp">Lauter</button><button data-sound="volDown">Leiser</button>
      <button id="stopMode" aria-pressed="false">Einzeln stoppen</button></div>
  </section>
  <section id="combat">
    <div class="list" id="combatants"></div>
    <div class="side wide"><div id="round"></div>
      <button id="startCombat">Kampf starten</button><button id="nextTurn" class="primary">Nächster Zug</button>
      <button id="previousTurn">Zurück</button><button id="nextRound">Nächste Runde</button></div>
  </section>
  <section id="scenes"><div class="grid" id="sceneList"></div></section>
</main>
<dialog id="conditions"><header><strong id="condTitle"></strong><button id="condClose">Fertig</button></header>
  <div class="grid" id="condList"></div></dialog>
<div id="toast" role="alert"></div></body></html>`;

export function mount(win, adapter) {
  const doc = win.document;
  doc.open();
  doc.write(PAGE(adapter.css));
  doc.close();

  const $ = id => doc.getElementById(id);
  let state = null;
  let sounds = [];
  let group = null;
  let stopMode = false;
  let condTarget = null;
  let armedScene = null;
  let armTimer;
  let toastTimer;
  let shownTurn = null;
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
    ($('conditions').open ? $('conditions') : doc.body).append($('toast'));
    $('toast').textContent = text;
    $('toast').classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('on'), 4000);
  }
  const guard = async action => { try { await action(); } catch (e) { console.error('dmsedge', e); toast(e.message); } };
  const command = (op, args) => guard(() => adapter.command(op, args));

  // --- Sounds ---
  const soundKey = s => `${s.kind}:${s.id}`;
  const recentKeys = () => { try { return JSON.parse(localStorage.getItem('dmsedge-recent')) ?? []; } catch { return []; } };
  function play(s) {
    guard(() => adapter.sound({ op: stopMode ? 'stop' : 'play', kind: s.kind, id: s.id }));
    if (stopMode) return;
    localStorage.setItem('dmsedge-recent', JSON.stringify([soundKey(s), ...recentKeys().filter(k => k !== soundKey(s))].slice(0, 4)));
    renderQuick();
  }
  function renderQuick() {
    const recent = recentKeys().map(k => sounds.find(s => soundKey(s) === k)).filter(Boolean);
    const list = [...new Set([...recent, ...sounds])].slice(0, 4);
    // Reihenfolge stabil halten, damit die Tasten beim Antippen nicht wandern.
    list.sort((a, b) => sounds.indexOf(a) - sounds.indexOf(b));
    $('quickSounds').replaceChildren(...list.map(s => el('button', { textContent: s.name, onclick: () => play(s) })));
  }
  function picker() {
    const input = el('input', { type: 'file', accept: '.json' });
    input.onchange = () => guard(async () => {
      await adapter.saveSounds(await input.files[0].text());
      loadSounds();
    });
    return el('div', { className: 'picker' },
      sounds.length ? 'Soundboard neu laden:' : 'Noch keine Sounds. Wähle deine soundboard.json aus:', input);
  }
  function renderSounds() {
    const groups = [...new Set(sounds.map(s => s.group))];
    if (!groups.includes(group)) group = groups[0];
    $('groups').replaceChildren(...groups.map(g => el('button', {
      textContent: g, className: g === group ? 'on' : '', onclick: () => { group = g; renderSounds(); }
    })));
    $('sounds').replaceChildren(
      ...sounds.filter(s => s.group === group).map(s => el('button', { textContent: s.name, onclick: () => play(s) })),
      picker());
    renderQuick();
  }
  function loadSounds() {
    guard(() => { sounds = adapter.sounds(); });
    renderSounds();
  }
  function changeVolume(delta) {
    const level = Math.max(0, Math.min(150, adapter.volume() + delta));
    guard(async () => {
      await adapter.sound({ op: 'volume', level });
      toast(`Lautstärke ${level} %`);
    });
  }

  // --- Anzeige ---
  const statusName = id => state.statuses.find(s => s.id === id)?.name;
  const conditionText = a => (a.conditions ?? []).map(statusName).filter(Boolean).join(', ');
  const hpText = hp => hp ? `${hp.value}${hp.temp ? `+${hp.temp}` : ''} / ${hp.max}` : '–';
  const stat = (label, value) => el('div', {}, el('small', { textContent: label }), String(value ?? '–'));

  function portrait(a) {
    const initials = el('span', { className: 'initials', textContent: a.name.replace(/\(.*?\)/g, '').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('') });
    const box = el('div', { className: 'portrait' }, initials);
    if (a.img && !brokenImages.has(a.img)) {
      box.append(el('img', { src: a.img, alt: '', onload: () => initials.remove(), onerror: e => { brokenImages.add(a.img); e.target.remove(); } }));
    }
    box.append(el('span', { className: 'ac' }, el('small', { textContent: 'RK' }), String(a.ac ?? '–')));
    return box;
  }
  const slotRow = s => el('span', { className: 'slot' }, `${s.level} `,
    el('b', { textContent: '●'.repeat(Math.max(0, Math.min(s.value, s.max))) + '○'.repeat(Math.max(0, s.max - s.value)) }));

  function memberCard(a) {
    const pct = a.hp?.max ? Math.max(0, Math.min(100, a.hp.value / a.hp.max * 100)) : 0;
    const fill = el('i', { className: pct <= 33 ? 'low' : '' });
    fill.style.width = `${pct}%`;
    return el('button', { className: 'card', onclick: () => openConditions(a.uuid) },
      el('div', { className: 'head' }, portrait(a),
        el('div', { className: 'who' },
          el('span', { className: 'name', textContent: a.name }),
          a.form ? el('span', { className: 'form', textContent: `Wildshape: ${a.form}` }) : el('span', { textContent: a.species ?? '' }),
          el('small', { textContent: a.classes ?? '' }),
          el('span', { className: `hp${pct <= 33 ? ' low' : ''}` }, a.hp ? `${a.hp.value}/${a.hp.max}` : '–',
            a.hp?.temp ? el('em', { textContent: ` +${a.hp.temp}` }) : null),
          el('div', { className: 'bar' }, fill))),
      el('div', { className: 'passives' },
        stat('Wahrnehm.', a.passive), stat('Motiv', a.insight), stat('Nachforsch.', a.investigation)),
      el('div', { className: 'magic' },
        a.spellDc ? el('span', { className: 'dc', textContent: `SG ${a.spellDc}` }) : null,
        ...a.slots.map(slotRow)),
      conditionText(a) ? el('span', { className: 'cond', textContent: conditionText(a) }) : null);
  }

  function renderOverview() {
    $('members').replaceChildren(...(state.party.length ? state.party.map(memberCard)
      : [empty('Keinem Spieler ist ein Charakter zugewiesen.')]));
    const combat = state.combat?.started ? state.combat : null;
    const list = combat?.combatants ?? [];
    const at = list.findIndex(c => c.current);
    const next = at < 0 ? null : [...list.slice(at + 1), ...list.slice(0, at + 1)].find(c => !c.defeated);
    $('turnRound').textContent = combat ? `Runde ${combat.round}` : 'Kampf';
    $('turnNow').textContent = list[at]?.name ?? 'Kein Kampf';
    $('turnNext').textContent = next ? `Danach: ${next.name}` : '';
    $('quickNext').disabled = !combat;
    $('activeScene').textContent = state.scenes.find(s => s.active)?.name ?? '–';
  }

  function renderCombat() {
    const combat = state.combat;
    $('round').textContent = combat?.started ? `Runde ${combat.round}` : '';
    for (const id of ['nextTurn', 'previousTurn', 'nextRound']) $(id).disabled = !combat?.started;
    $('startCombat').disabled = !combat || combat.started;
    $('combatants').replaceChildren(...(combat?.combatants.length
      ? combat.combatants.map(c => el('button', {
        className: `row${c.current ? ' current' : ''}${c.defeated ? ' defeated' : ''}`,
        onclick: () => c.uuid && openConditions(c.uuid)
      },
        el('span', { className: 'init', textContent: c.initiative ?? '–' }),
        el('span', { className: 'name' }, c.name, el('small', { textContent: [c.hidden && 'versteckt', conditionText(c)].filter(Boolean).join(' · ') })),
        stat('TP', hpText(c.hp)), stat('RK', c.ac)))
      : [empty('Kein Kampf aktiv.')]));
    scrollToTurn();
  }
  // Nur beim Zugwechsel scrollen, sonst springt die Liste beim Blättern zurück.
  function scrollToTurn() {
    const current = state?.combat?.combatants.find(c => c.current)?.id ?? null;
    const row = $('combatants').querySelector('.current');
    if (current === shownTurn || !row?.offsetParent) return;
    shownTurn = current;
    row.scrollIntoView({ block: 'nearest' });
  }

  function renderScenes() {
    $('sceneList').replaceChildren(...(state.scenes.length ? state.scenes.map(sc => el('button', {
      textContent: sc.id === armedScene ? `Aktivieren? ${sc.name}` : sc.name,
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
    })) : [empty('Keine Szenen.')]));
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
      textContent: st.name,
      className: actor.conditions.includes(st.id) ? 'on' : '',
      onclick: () => command('toggleCondition', { uuid: actor.uuid, statusId: st.id })
    })));
  }

  // --- Bedienung ---
  doc.querySelectorAll('nav [data-tab]').forEach(b => b.onclick = () => {
    doc.querySelectorAll('nav [data-tab], main section').forEach(n => n.classList.remove('on'));
    b.classList.add('on');
    $(b.dataset.tab).classList.add('on');
    scrollToTurn();
  });
  const soundActions = {
    stopAll: () => guard(() => adapter.sound({ op: 'stopAll' })),
    volUp: () => changeVolume(10),
    volDown: () => changeVolume(-10)
  };
  doc.querySelectorAll('[data-sound]').forEach(b => b.onclick = soundActions[b.dataset.sound]);
  $('stopMode').onclick = () => { stopMode = !stopMode; $('stopMode').setAttribute('aria-pressed', stopMode); };
  for (const op of ['startCombat', 'nextTurn', 'previousTurn', 'nextRound']) $(op).onclick = () => command(op);
  $('quickNext').onclick = () => command('nextTurn');
  $('condClose').onclick = () => $('conditions').close();
  $('full').onclick = () => doc.documentElement.requestFullscreen();

  loadSounds();

  return {
    render(next) {
      state = next;
      $('status').textContent = `Foundry: ${state.world}`;
      renderOverview();
      renderCombat();
      renderScenes();
      renderConditions();
    },
    disconnected() {
      $('status').textContent = 'Foundry wird neu geladen oder wurde geschlossen …';
      $('status').style.color = 'var(--accent)';
    }
  };
}
