import * as db from './db.js';
import { seedExercises, defaultSettings } from './seed.js';
import {
  DAYS,
  DAY_LABEL,
  lastTime,
  newestFirst,
  nextTimeHint,
  suggestDay,
  toDateStr,
  uid,
} from './logic.js';

// ---------- State ----------
// Everything the screen shows comes from here. Change it, then call render().
const S = {
  tab: 'workout',
  date: today(),
  day: null, // null = use the suggested day
  exId: null, // exercise picked on the Workout tab
  exercises: [],
  logs: [],
  meals: [],
  weights: [],
  settings: null,
};

function today() {
  return toDateStr(new Date());
}

// Re-read the whole database. It's small, so this is simpler than tracking changes.
async function reload() {
  const [exercises, logs, meals, weights, settings] = await Promise.all(
    db.STORES.map((s) => db.getAll(s)),
  );
  if (!settings.length) {
    // First launch: write the starting plan and targets.
    await db.putMany('exercises', seedExercises());
    await db.put('settings', defaultSettings);
    return reload();
  }
  S.exercises = exercises.sort((a, b) => a.order - b.order);
  S.logs = logs.sort(newestFirst);
  S.meals = meals.sort(newestFirst);
  S.weights = weights.sort(newestFirst);
  S.settings = settings[0];
  render();
}

// ---------- Helpers ----------
const $ = (sel) => document.querySelector(sel);

// Escape user text before putting it into HTML, so a note like "<b>" shows as text
// instead of being treated as code.
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

const num = (v) => (v == null || String(v).trim() === '' ? null : Number(v));
const fmt = (n) => (n == null ? '–' : Math.round(n * 10) / 10);

function fmtDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

const repRange = (ex) => (ex.minReps === ex.maxReps ? ex.maxReps : `${ex.minReps}–${ex.maxReps}`);
const fmtSets = (l) => `${fmt(l.weight)} lb · ${l.reps.map(fmt).join(' / ')}`;

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 1500);
}

// ---------- Workout tab ----------
function workoutView() {
  const suggested = suggestDay(S.logs, S.date);
  const day = S.day ?? suggested;
  const exs = S.exercises.filter((e) => e.day === day);
  const todays = S.logs.filter((l) => l.date === S.date);
  const done = new Set(todays.map((l) => l.exerciseId));
  const ex = S.exercises.find((e) => e.id === S.exId);

  return `
    <label class="field">Date
      <input type="date" value="${S.date}" data-change="date">
    </label>
    <div class="seg">
      ${DAYS.map((d) => `<button data-action="day" data-day="${d}" class="${d === day ? 'on' : ''}">${DAY_LABEL[d]}</button>`).join('')}
    </div>
    <p class="muted">Suggested: ${DAY_LABEL[suggested]}</p>

    <div class="ex-list">
      ${
        exs.map((e) => `
          <button data-action="pick" data-id="${e.id}"
            class="${e.id === S.exId ? 'on' : ''} ${done.has(e.id) ? 'done' : ''}">
            ${done.has(e.id) ? '✓ ' : ''}${esc(e.name)}
          </button>`).join('') || '<p class="muted">No exercises for this day. Add some in Plan.</p>'
      }
    </div>

    ${ex ? logForm(ex) : ''}

    <h2>${S.date === today() ? 'Today' : fmtDate(S.date)}</h2>
    <div class="card">
      ${todays.length ? todays.map(logRow).join('') : '<p class="muted">Nothing logged yet.</p>'}
    </div>

    ${historyView()}
  `;
}

function logForm(ex) {
  const existing = S.logs.find((l) => l.date === S.date && l.exerciseId === ex.id);
  const last = lastTime(S.logs, ex.id, S.date);
  // Prefill weight from today's row, else last time's, so you rarely have to type it.
  const weight = existing?.weight ?? last?.weight ?? '';
  const reps = existing?.reps ?? [];

  return `
    <form class="card" data-form="log">
      <h2>${esc(ex.name)}</h2>
      <p class="muted">${ex.sets} × ${repRange(ex)}${ex.note ? ` · ${esc(ex.note)}` : ''}</p>
      ${
        last
          ? `<p class="last">Last time (${fmtDate(last.date)}): ${fmtSets(last)}
               → <span class="hint ${nextTimeHint(last.reps, ex) === 'Add weight' ? 'up' : ''}">${nextTimeHint(last.reps, ex)}</span>
               ${last.notes ? `<br><span class="note">${esc(last.notes)}</span>` : ''}</p>`
          : '<p class="muted">First time logging this one.</p>'
      }
      <label class="field">Weight (lbs)
        <input name="weight" type="number" inputmode="decimal" step="any" min="0" value="${weight}">
      </label>
      <div class="grid3">
        ${Array.from({ length: ex.sets }, (_, i) => `
          <label class="field">Set ${i + 1}
            <input name="r${i}" type="number" inputmode="numeric" min="0" value="${reps[i] ?? ''}">
          </label>`).join('')}
      </div>
      <label class="field">Notes
        <input name="notes" value="${esc(existing?.notes)}" placeholder="e.g. shoulder twinge set 3">
      </label>
      <button class="primary">${existing ? 'Update' : 'Save'}</button>
      <p class="muted">Save after each set if you like. It updates the same row.</p>
    </form>
  `;
}

function logRow(l) {
  const ex = S.exercises.find((e) => e.id === l.exerciseId);
  const hint = ex ? nextTimeHint(l.reps, ex) : '';
  return `
    <div class="item">
      <div>
        <b>${esc(l.name)}</b>
        <div>${fmtSets(l)}${hint ? ` · <span class="hint ${hint === 'Add weight' ? 'up' : ''}">${hint}</span>` : ''}</div>
        ${l.notes ? `<div class="note">${esc(l.notes)}</div>` : ''}
      </div>
      <div class="actions">
        <button class="small" data-action="edit-log" data-id="${l.id}">Edit</button>
        <button class="small danger" data-action="del-log" data-id="${l.id}" aria-label="Delete">✕</button>
      </div>
    </div>`;
}

function historyView() {
  const byDate = new Map();
  for (const l of S.logs) {
    if (l.date === S.date) continue;
    if (!byDate.has(l.date)) byDate.set(l.date, []);
    byDate.get(l.date).push(l);
  }
  if (!byDate.size) return '';
  return `
    <h2>History</h2>
    ${[...byDate].slice(0, 60).map(([date, rows]) => `
      <details class="card">
        <summary>${fmtDate(date)} · ${DAY_LABEL[rows[0].day] ?? ''}</summary>
        ${rows.map(logRow).join('')}
      </details>`).join('')}
  `;
}

async function saveLog(form) {
  const ex = S.exercises.find((e) => e.id === S.exId);
  const f = new FormData(form);
  const existing = S.logs.find((l) => l.date === S.date && l.exerciseId === ex.id);
  await db.put('logs', {
    id: existing?.id ?? uid(),
    createdAt: existing?.createdAt ?? Date.now(),
    date: S.date,
    day: ex.day,
    exerciseId: ex.id,
    name: ex.name, // copy, so renaming the exercise later doesn't rewrite history
    weight: num(f.get('weight')),
    reps: Array.from({ length: ex.sets }, (_, i) => num(f.get(`r${i}`))),
    notes: f.get('notes').trim(),
  });
  S.day = ex.day;
  toast('Saved');
  await reload();
}

// ---------- Wiring ----------
const views = { workout: workoutView };

// Buttons carry data-action="name"; one listener handles them all ("event delegation").
const actions = {
  tab: (b) => {
    S.tab = b.dataset.tab;
    render();
    scrollTo(0, 0);
  },
  day: (b) => {
    S.day = b.dataset.day;
    S.exId = null;
    render();
  },
  pick: (b) => {
    S.exId = S.exId === b.dataset.id ? null : b.dataset.id;
    render();
  },
  'edit-log': (b) => {
    const l = S.logs.find((x) => x.id === b.dataset.id);
    const ex = S.exercises.find((e) => e.id === l.exerciseId);
    if (!ex) return toast('That exercise was deleted from the plan');
    S.date = l.date;
    S.day = ex.day;
    S.exId = ex.id;
    render();
    scrollTo(0, 0);
  },
  'del-log': async (b) => {
    if (!confirm('Delete this entry?')) return;
    await db.del('logs', b.dataset.id);
    await reload();
  },
};

const forms = { log: saveLog };

const changes = {
  date: (el) => {
    S.date = el.value || today();
    S.day = null;
    S.exId = null;
    render();
  },
};

function render() {
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  $('#main').innerHTML = views[S.tab]();
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (b) actions[b.dataset.action]?.(b);
});
document.addEventListener('submit', (e) => {
  e.preventDefault(); // stop the browser from reloading the page
  forms[e.target.dataset.form]?.(e.target);
});
document.addEventListener('change', (e) => {
  const c = e.target.dataset.change;
  if (c) changes[c]?.(e.target);
});

reload();
