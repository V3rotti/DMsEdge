// Oberfläche außerhalb von Foundry (Widget oder Browserseite): spricht mit dem Helfer.
export function connectHelper(win, mount, { url, key, ...options }) {
  let ws = null;
  let sounds = [];
  let nextId = 1;
  let closed = false;
  let retry;
  const waiting = new Map();

  function request(msg) {
    if (ws?.readyState !== 1) return Promise.reject(new Error('The DMsEdge helper is not running'));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error('No answer from the helper')); }, 10000);
      waiting.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ ...msg, id }));
    });
  }

  const view = mount(win, {
    ...options,
    sounds: () => sounds,
    sound: cmd => request({ type: 'sound', cmd }),
    command: (op, args) => request({ type: 'command', op, args }),
    discord: (op, args) => request({ type: 'discord', op, args }),
    // Nur das Widget liegt auf einer iCUE-Seite.
    nextPage: options.noFullscreen ? () => request({ type: 'page' }) : undefined
  });

  function connect() {
    if (closed) return;
    ws = new WebSocket(url);
    ws.onopen = () => key && ws.send(JSON.stringify({ type: 'hello', key }));
    ws.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.type === 'init') {
        sounds = msg.sounds;
        view.reloadSounds();
      } else if (msg.type === 'foundry') {
        view.render(msg.connected ? msg.state : null);
      } else if (msg.type === 'discord') {
        view.renderDiscord(msg.state);
      } else if (msg.type === 'reply') {
        const entry = waiting.get(msg.id);
        if (!entry) return;
        waiting.delete(msg.id);
        clearTimeout(entry.timer);
        msg.error ? entry.reject(new Error(msg.error)) : entry.resolve(msg.result);
      }
    };
    ws.onclose = ({ code }) => {
      if (closed) return;
      view.render(null);
      view.renderDiscord(null);
      view.setStatus(code === 4003 || code === 4001 ? 'Wrong pairing key' : 'Helper not running, retrying …');
      retry = setTimeout(connect, 3000);
    };
  }
  connect();

  return { close() { closed = true; clearTimeout(retry); ws?.close(); } };
}
