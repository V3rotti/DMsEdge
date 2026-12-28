// Foundry-Seite der Verbindung zum Helfer (für Widget und Browserseite).
export function createBridge({ settings, snapshot, execute, notify }) {
  let ws = null;
  let retry;
  let lastSent = null;

  function push() {
    if (ws?.readyState !== 1) return;
    const json = JSON.stringify({ type: 'state', state: snapshot() });
    if (json === lastSent) return;
    ws.send(json);
    lastSent = json;
  }

  function connect() {
    clearTimeout(retry);
    if (ws) { ws.onclose = null; ws.close(); ws = null; }
    const { enabled, key, port } = settings();
    if (!enabled) return;
    const socket = ws = new WebSocket(`ws://127.0.0.1:${port}/foundry`);
    socket.onopen = () => socket.send(JSON.stringify({ type: 'hello', key: key.trim() }));
    socket.onmessage = async ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.type === 'welcome') { lastSent = null; return push(); }
      if (msg.type !== 'command') return;
      let reply;
      try {
        reply = { result: await execute(msg.op, msg.args) ?? null };
      } catch (e) {
        reply = { error: e.message };
      }
      socket.send(JSON.stringify({ type: 'reply', id: msg.id, ...reply }));
    };
    socket.onclose = ({ code }) => {
      if (code === 4003) return notify('DMsEdge: the pairing key is wrong.');
      if (code === 4000) return; // Ein anderes Foundry-Fenster hat übernommen.
      retry = setTimeout(connect, 5000);
    };
  }

  return { connect, push, connected: () => ws?.readyState === 1 };
}
