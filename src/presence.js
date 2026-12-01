import { project, slotId } from './live.js';

function point(raw) {
  if (!Number.isFinite(raw?.x) || !Number.isFinite(raw.y)) return null;
  const result = { x: Math.max(-180, Math.min(180, raw.x)), y: Math.max(-90, Math.min(90, raw.y)) };
  if (slotId(raw.slot)) result.slot = raw.slot;
  return result;
}

export function mountPresence(render, load = () => import('https://loopfunder.com/js/world-presence.js')) {
  let revision = 0, wanted = false, channel, api, last = -Infinity, focus;
  let pending = Promise.resolve();
  function clear() {
    render({ count: null, peers: [] });
  }
  let timer;
  function sendFocus() {
    timer = undefined;
    if (!channel || !focus) return;
    last = performance.now();
    try {
      Promise.resolve(channel.move(focus)).catch(() => {});
    } catch {}
  }
  function move(raw) {
    focus = point(raw);
    if (!channel || !focus || timer !== undefined) return;
    const wait = 200 - (performance.now() - last);
    if (wait <= 0) sendFocus();
    else timer = setTimeout(sendFocus, Math.ceil(wait));
  }
  function enable(on) {
    if (on === wanted) return pending;
    wanted = on;
    const turn = ++revision;
    const closing = channel || api;
    channel = api = null;
    last = -Infinity;
    clearTimeout(timer);
    timer = undefined;
    clear();
    try {
      closing?.leave?.();
    } catch {}
    pending = pending.then(async () => {
      if (!on || revision !== turn) return;
      try {
        const module = await load();
        if (revision !== turn) return;
        const instance = module.createPresence?.() || module;
        api = instance;
        const session = await instance.join(project, {
          initialPoint: focus,
          onChange(state) {
            if (turn !== revision) return;
            if (state?.enabled !== true || !Array.isArray(state.visitors)) {
              clear();
              return;
            }
            const peers = [];
            for (const row of state.visitors.slice(0, 100)) {
              const p = point(row);
              if (!p || (state.selfKey && row.key === state.selfKey)) continue;
              const label = typeof row.handle === 'string' && /^[a-z0-9][a-z0-9-]{0,38}$/i.test(row.handle)
                ? row.handle
                : 'a visitor';
              peers.push({ ...p, label });
              if (peers.length === 50) break;
            }
            render({
              peers,
              count: Number.isSafeInteger(state.count) && state.count >= 0 ? state.count : null,
            });
          },
        });
        if (turn !== revision) {
          session?.leave?.();
          return;
        }
        if (session?.active === false || session === false) {
          clear();
          return;
        }
        channel = session?.move ? session : instance;
        if (focus) move(focus);
      } catch {
        if (turn === revision) clear();
      }
    });
    return pending;
  }
  return { enable, move };
}
