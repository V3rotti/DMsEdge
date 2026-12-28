const BASE = 'https://syrinscape.com/online/frontend-api';

export function commandPath(cmd) {
  const { op, kind, id } = cmd;
  if (op === 'stopAll') return '/stop-all/';
  if (op === 'volume') return `/global-volume/${cmd.delta > 0 ? '+0.05' : '-0.05'}/`;
  if ((op === 'play' || op === 'stop') && ['moods', 'elements'].includes(kind) && Number.isInteger(id)) {
    return `/${kind}/${id}/${op}/`;
  }
  throw new Error('Unknown sound command');
}

export async function send(cmd, { token, dryRun }) {
  const p = commandPath(cmd);
  if (dryRun) {
    console.log(`[Testlauf] Syrinscape ${p}`);
    return;
  }
  if (!token) throw new Error('No Syrinscape token. Run the Stream Deck import first.');
  // Fehlermeldungen dürfen die URL nicht enthalten, sie trägt den Token.
  const res = await fetch(`${BASE}${p}?auth_token=${token}`, { signal: AbortSignal.timeout(8000) })
    .catch(() => { throw new Error('Syrinscape is not reachable'); });
  if (!res.ok) throw new Error(`Syrinscape answered with status ${res.status}`);
}
