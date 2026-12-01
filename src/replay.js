import { project, readDesk, slotId } from './live.js';

export function makeReplay(lights, rows) {
  const records = new Map(lights.map((l) => [l.id, l]));
  const steps = [], current = new Set(), former = new Set();
  for (const row of rows || []) {
    const accepted = Date.parse(row?.accepted_at), removed = Date.parse(row?.removed_at);
    if (
      !slotId(row?.item_id) || !Number.isFinite(accepted) ||
      (row.removed_at != null && !(removed >= accepted))
    ) continue;
    const id = row.item_id;
    steps.push({ id, time: accepted, row, remove: false });
    if (Number.isFinite(removed)) {
      former.add(id);
      steps.push({ id, time: removed, row, remove: true });
    } else current.add(id);
  }
  for (const { id } of lights) {
    if (!current.has(id)) {
      steps.push({ id, time: former.has(id) ? Infinity : -Infinity, row: {}, remove: false });
    }
  }
  steps.sort((a, b) =>
    a.time - b.time || a.id.localeCompare(b.id) ||
    Date.parse(a.row.accepted_at) - Date.parse(b.row.accepted_at) || Number(a.remove) - Number(b.remove)
  );
  return {
    steps,
    duration: Math.min(40000, steps.length * 250),
    frame(position) {
      if (position >= steps.length) return { lights, historic: [], end: true };
      const active = new Map();
      for (const step of steps.slice(0, position)) {
        if (!step.remove) active.set(step.id, step.row);
        else if (active.get(step.id) === step.row) active.delete(step.id);
      }
      const shown = [], historic = [];
      for (const [id, row] of active) {
        if (records.has(id) && !row.removed_at) shown.push(records.get(id));
        else historic.push(id);
      }
      return { lights: shown, historic, end: false };
    },
  };
}

export function replayPlayer({ world, render, mode, reduced }) {
  const el = (id) => document.getElementById(id);
  const range = el('scrub'), play = el('play'), panel = el('replay-panel');
  let historyRead, plan, active = false, epoch = 0, frame, playing, position, clock, last;
  function pause() {
    playing = false;
    cancelAnimationFrame(frame);
    play.textContent = plan && position === plan.steps.length ? 'Play again' : 'Play';
  }
  function seek(next, animate = false) {
    position = next;
    range.value = String(next);
    const state = plan.frame(next), step = plan.steps[next - 1];
    const date = Number.isFinite(step?.time)
      ? new Date(step.time).toISOString().slice(0, 10) + ' UTC'
      : step
      ? 'Date unrecorded'
      : 'Before the first arrival';
    const count = state.lights.length + state.historic.length;
    const label = step ? step.id.toUpperCase() + (step.remove ? ' removed' : ' placed') : 'Empty chart';
    el('replay-status').textContent = date + ' · ' + count + (count === 1 ? ' station' : ' stations') +
      ' · ' + label;
    range.setAttribute('aria-valuetext', el('replay-status').textContent);
    render(state, animate && step && !step.remove ? step.id : null);
  }
  function tick(now) {
    if (!playing) return;
    clock += (now - last) * Number(el('speed').value);
    last = now;
    const next = Math.min(plan.steps.length, Math.floor(clock * plan.steps.length / plan.duration));
    if (next !== position) seek(next, true);
    if (next === plan.steps.length) pause();
    else frame = requestAnimationFrame(tick);
  }
  function start() {
    if (!plan?.steps.length) return;
    if (position === plan.steps.length) seek(0);
    clock = plan.duration * position / plan.steps.length;
    last = performance.now();
    playing = true;
    play.textContent = 'Pause';
    frame = requestAnimationFrame(tick);
  }
  range.oninput = () => {
    seek(range.valueAsNumber);
    pause();
  };
  play.onclick = () => playing ? pause() : start();
  async function sync(focus = false) {
    const next = new URLSearchParams(location.search).get('replay') === '1';
    if (next === active || !world.index) return;
    active = next;
    const turn = ++epoch;
    pause();
    plan = null;
    panel.hidden = !active;
    el('replay').hidden = active;
    mode(active);
    if (focus) el(active ? 'back-live' : 'replay').focus({ preventScroll: true });
    if (!active) {
      render(null);
      return;
    }
    render({ lights: [], historic: [], end: false });
    range.disabled = play.disabled = true;
    el('replay-status').textContent = 'Reading chart history…';
    historyRead ??= readDesk('timeline', '', fetch, AbortSignal.timeout(6000)).then((p) =>
      p?.project === project && Array.isArray(p.items) ? p : null
    ).catch(() => null);
    const history = await historyRead;
    if (epoch !== turn) return;
    plan = makeReplay(world.lights, history?.items);
    el('history-note').textContent = !history
      ? 'Using published chart order.'
      : history.truncated
      ? 'Available history is partial.'
      : '';
    range.max = plan.steps.length;
    range.disabled = play.disabled = !plan.steps.length;
    seek(0);
    pause();
    if (!document.hidden && !reduced.matches) start();
  }
  function change(enabled) {
    const url = new URL(location.href);
    if (enabled) url.searchParams.set('replay', '1');
    else url.searchParams.delete('replay');
    history.pushState(null, '', url);
    void sync(true);
  }
  el('replay').onclick = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    change(true);
  };
  el('back-live').onclick = () => change(false);
  window.addEventListener('popstate', () => sync(true));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  reduced.addEventListener('change', () => {
    if (reduced.matches) pause();
  });
  return {
    sync,
    get active() {
      return active;
    },
  };
}
