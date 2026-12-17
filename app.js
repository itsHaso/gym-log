import * as db from './db.js';
import { seedExercises, defaultSettings } from './seed.js';
import { lookupProduct, scanBarcode } from './scan.js';
import {
  DAYS,
  DAY_LABEL,
  dayTotals,
  findPRs,
  forGrams,
  isComplete,
  kcalStatus,
  lastTime,
  pastMeals,
  newestFirst,
  nextTimeHint,
  nextUp,
  suggestDay,
  toDateStr,
  uid,
  weightTrend,
} from './logic.js';

// ---------- State ----------
// Everything the screen shows comes from here. Change it, then call render().
const S = {
  tab: 'workout',
  date: today(),
  day: null, // null = use the suggested day
  exId: undefined, // open exercise: undefined = follow the plan, null = closed
  planEdit: null, // exercise id being edited, or 'new:<day>'
  histOpen: new Set(), // dates opened on the History tab, so they stay open after a change
  painOnly: false, // History filter
  prs: new Map(), // logId -> personal record, worked out on every reload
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
  S.prs = findPRs(S.logs);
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
function toast(msg, ms = 1500) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

// ---------- Workout tab ----------
function workoutView() {
  const suggested = suggestDay(S.logs, S.date);
  const day = S.day ?? suggested;
  const exs = S.exercises.filter((e) => e.day === day);
  const todays = S.logs.filter((l) => l.date === S.date);
  const rowFor = (e) => todays.find((l) => l.exerciseId === e.id);
  const doneCount = exs.filter((e) => isComplete(rowFor(e), e)).length;
  // undefined = follow the plan (open "next up"); null = you closed it.
  if (S.exId === undefined) S.exId = nextUp(exs, todays)?.id ?? null;

  return `
    <label class="field">Date
      <input type="date" value="${S.date}" data-change="date">
    </label>
    <div class="seg">
      ${DAYS.map((d) => `<button data-action="day" data-day="${d}" class="${d === day ? 'on' : ''}">${DAY_LABEL[d]}</button>`).join('')}
    </div>
    <p class="muted">Suggested: ${DAY_LABEL[suggested]}</p>

    ${
      exs.length
        ? `<h2>${DAY_LABEL[day]} · ${doneCount === exs.length ? 'all done 💪' : `${doneCount} of ${exs.length} done`}</h2>
           <p class="muted">Plan order is a guide. Machine taken? Tap any exercise.</p>`
        : '<p class="muted">No exercises for this day. Add some in Plan.</p>'
    }
    <div class="ex-list">
      ${exs.map((e, i) => {
        const row = rowFor(e);
        const complete = isComplete(row, e);
        const logged = row ? row.reps.filter((r) => r != null).length : 0;
        const mark = complete ? '✓' : logged ? `${logged}/${e.sets}` : i + 1;
        return `
          <button data-action="pick" data-id="${e.id}"
            class="${e.id === S.exId ? 'on' : ''} ${complete ? 'done' : ''}">
            <span class="num">${mark}</span>${esc(e.name)}
          </button>
          ${e.id === S.exId ? logForm(e) : ''}`;
      }).join('')}
    </div>

    <h2>${S.date === today() ? 'Today' : fmtDate(S.date)}</h2>
    <div class="card">
      ${todays.length ? todays.map(logRow).join('') : '<p class="muted">Nothing logged yet.</p>'}
    </div>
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
               ${last.pain ? '<br><span class="pain">⚠ Pain last time</span>' : ''}
               ${last.notes ? `<br><span class="note">${esc(last.notes)}</span>` : ''}</p>`
          : '<p class="muted">First time logging this one.</p>'
      }
      <label class="field">Weight (lbs)
        <input name="weight" type="number" inputmode="decimal" step="any" min="0" value="${weight}">
      </label>
      <div class="sets">
        <div class="sets-head"><span>Set</span><span>Previous</span><span>Reps</span></div>
        ${Array.from({ length: ex.sets }, (_, i) => `
          <div class="set ${reps[i] != null ? 'done' : ''}">
            <b>${reps[i] != null ? '✓' : i + 1}</b>
            <span class="prev">${last?.reps[i] != null ? `${fmt(last.weight)} × ${fmt(last.reps[i])}` : '–'}</span>
            <input name="r${i}" type="number" inputmode="numeric" min="0" value="${reps[i] ?? ''}" aria-label="Set ${i + 1} reps">
          </div>`).join('')}
      </div>
      <label class="check">
        <input type="checkbox" name="pain" ${existing?.pain ? 'checked' : ''}> ⚠ Pain or discomfort
      </label>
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
        ${S.prs.has(l.id) ? `<div class="pr">🏆 ${S.prs.get(l.id).text}</div>` : ''}
        ${l.pain ? '<span class="pain">⚠ Pain</span>' : ''}
        ${l.notes ? `<div class="note">${esc(l.notes)}</div>` : ''}
      </div>
      <div class="actions">
        <button class="small" data-action="edit-log" data-id="${l.id}">Edit</button>
        <button class="small danger" data-action="del-log" data-id="${l.id}" aria-label="Delete">✕</button>
      </div>
    </div>`;
}

// ---------- History tab ----------
// Every workout day, newest first. Tap a day to open it.
function historyView() {
  const byDate = new Map();
  for (const l of S.logs) {
    if (S.painOnly && !l.pain) continue;
    if (!byDate.has(l.date)) byDate.set(l.date, []);
    byDate.get(l.date).push(l);
  }
  const filter = `
    <label class="check">
      <input type="checkbox" data-change="pain-only" ${S.painOnly ? 'checked' : ''}> Only show lifts flagged ⚠ Pain
    </label>`;
  if (!byDate.size) {
    return `<h1>History</h1>${S.logs.length ? filter : ''}
      <p class="muted">${S.painOnly ? 'No pain flagged. 👍' : 'Nothing logged yet. Your workouts show up here, one entry per day.'}</p>`;
  }
  const thisYear = today().slice(0, 4);
  return `
    <h1>History</h1>
    ${filter}
    <p class="muted">${byDate.size} ${S.painOnly ? `day${byDate.size === 1 ? '' : 's'} with pain flagged` : `workout day${byDate.size === 1 ? '' : 's'}`}. Tap a day to see what you did.</p>
    ${[...byDate].map(([date, rows]) => {
      const days = [...new Set(rows.map((l) => DAY_LABEL[l.day] ?? ''))].join(' / ');
      const year = date.slice(0, 4) === thisYear ? '' : ` ${date.slice(0, 4)}`;
      return `
        <details class="card" data-date="${date}" ${S.histOpen.has(date) ? 'open' : ''}>
          <summary>${fmtDate(date)}${year} · ${days}
            <span class="muted" style="margin-left:auto">${rows.some((l) => S.prs.has(l.id)) ? '🏆 ' : ''}${rows.some((l) => l.pain) ? '⚠ ' : ''}${rows.length} exercise${rows.length === 1 ? '' : 's'}</span></summary>
          ${rows.toReversed().map(logRow).join('')}
        </details>`;
    }).join('')}
  `;
}

async function saveLog(form) {
  const ex = S.exercises.find((e) => e.id === S.exId);
  const f = new FormData(form);
  const existing = S.logs.find((l) => l.date === S.date && l.exerciseId === ex.id);
  const id = existing?.id ?? uid();
  const prBefore = S.prs.get(id)?.text;
  await db.put('logs', {
    id,
    createdAt: existing?.createdAt ?? Date.now(),
    date: S.date,
    day: ex.day,
    exerciseId: ex.id,
    name: ex.name, // copy, so renaming the exercise later doesn't rewrite history
    weight: num(f.get('weight')),
    reps: Array.from({ length: ex.sets }, (_, i) => num(f.get(`r${i}`))),
    pain: f.get('pain') === 'on',
    notes: f.get('notes').trim(),
  });
  S.day = ex.day;
  await reload();
  // Only celebrate a PR the first time this save makes it one (not on every later save).
  const pr = S.prs.get(id)?.text;
  const celebrate = pr && pr !== prBefore ? () => toast(`🏆 New PR! ${pr}`, 3500) : null;
  // Finished this exercise? Move on to the next unfinished one and start resting.
  const reps = Array.from({ length: ex.sets }, (_, i) => num(f.get(`r${i}`)));
  if (reps.every((r) => r != null)) {
    const todays = S.logs.filter((l) => l.date === S.date);
    const next = nextUp(S.exercises.filter((e) => e.day === ex.day), todays);
    S.exId = undefined;
    render();
    if (next) {
      startTimer(timer.lastSeconds);
      celebrate ? celebrate() : toast(`Next: ${next.name}`);
      $('form[data-form=log]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      celebrate ? celebrate() : toast('Workout done 💪');
    }
  } else {
    startTimer(timer.lastSeconds);
    celebrate ? celebrate() : toast('Saved');
  }
}

// ---------- Plan tab ----------
const GROUPS = [...DAYS, 'paused'];

function planView() {
  return `
    <h1>Plan</h1>
    <p class="muted">Paused exercises stay out of the Workout picker until you move them back.</p>
    ${GROUPS.map((day) => {
      const exs = S.exercises.filter((e) => e.day === day);
      return `
        <h2>${DAY_LABEL[day]}</h2>
        <div class="card">
          ${exs.map((e, i) => (S.planEdit === e.id ? planForm(e) : planRow(e, i, exs.length))).join('')}
          ${
            S.planEdit === `new:${day}`
              ? planForm({ day, sets: 3, minReps: 8, maxReps: 12, name: '', note: '' })
              : `<button data-action="plan-add" data-day="${day}">+ Add exercise</button>`
          }
        </div>`;
    }).join('')}
  `;
}

function planRow(e, i, count) {
  return `
    <div class="item">
      <div>
        <b>${esc(e.name)}</b>
        <div class="muted">${e.sets} × ${repRange(e)}${e.note ? ` · ${esc(e.note)}` : ''}</div>
      </div>
      <div class="actions">
        <button class="small" data-action="plan-move" data-id="${e.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
        <button class="small" data-action="plan-move" data-id="${e.id}" data-dir="1" ${i === count - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
        <button class="small" data-action="plan-edit" data-id="${e.id}">Edit</button>
      </div>
    </div>`;
}

function planForm(e) {
  // type="button" matters: inside a form, a plain <button> would submit it.
  return `
    <form data-form="plan" data-id="${e.id ?? ''}" class="item" style="display:block">
      <label class="field">Name <input name="name" required value="${esc(e.name)}"></label>
      <label class="field">Day
        <select name="day">
          ${GROUPS.map((d) => `<option value="${d}" ${d === e.day ? 'selected' : ''}>${DAY_LABEL[d]}</option>`).join('')}
        </select>
      </label>
      <div class="grid3">
        <label class="field">Sets <input name="sets" type="number" inputmode="numeric" min="1" max="10" required value="${e.sets}"></label>
        <label class="field">Min reps <input name="minReps" type="number" inputmode="numeric" min="1" required value="${e.minReps}"></label>
        <label class="field">Max reps <input name="maxReps" type="number" inputmode="numeric" min="1" required value="${e.maxReps}"></label>
      </div>
      <label class="field">Note <input name="note" value="${esc(e.note)}"></label>
      <div class="row">
        <button class="primary">Save</button>
        <button type="button" data-action="plan-cancel">Cancel</button>
        ${e.id ? `<button type="button" class="danger" data-action="plan-del" data-id="${e.id}">Delete</button>` : ''}
      </div>
    </form>`;
}

async function savePlan(form) {
  const f = new FormData(form);
  const minReps = num(f.get('minReps'));
  const maxReps = num(f.get('maxReps'));
  if (minReps > maxReps) return toast('Min reps must be ≤ max reps');
  const old = S.exercises.find((e) => e.id === form.dataset.id);
  const day = f.get('day');
  // New, or moved to another day → goes to the bottom of that day.
  const order = old && old.day === day ? old.order : Math.max(0, ...S.exercises.map((e) => e.order)) + 1;
  await db.put('exercises', {
    id: old?.id ?? uid(),
    day,
    name: f.get('name').trim(),
    sets: num(f.get('sets')),
    minReps,
    maxReps,
    note: f.get('note').trim(),
    order,
  });
  S.planEdit = null;
  toast('Plan saved');
  await reload();
}

// ---------- Meals tab ----------
function mealsView() {
  const { proteinTarget, kcalMin, kcalMax } = S.settings;
  const t = dayTotals(S.meals, S.date);
  const status = kcalStatus(t.kcal, kcalMin, kcalMax);
  const kcalMsg = {
    under: `${kcalMin - t.kcal} to go`,
    ok: 'On target',
    over: `${t.kcal - kcalMax} over`,
  }[status];
  const pct = (x, of) => Math.min(100, Math.round((x / of) * 100));
  const todays = S.meals.filter((m) => m.date === S.date);

  return `
    <label class="field">Date
      <input type="date" value="${S.date}" data-change="date">
    </label>

    <div class="card">
      <div class="macro">
        <span class="label">Protein</span>
        <div class="stat">
          <span class="big">${fmt(t.protein)}</span><span class="of">/ ${proteinTarget} g</span>
          ${t.protein >= proteinTarget ? '<span class="left ok-text">Hit it ✓</span>' : `<span class="left muted">${fmt(proteinTarget - t.protein)} g to go</span>`}
        </div>
        <div class="bar ${t.protein >= proteinTarget ? 'ok' : ''}"><span style="width:${pct(t.protein, proteinTarget)}%"></span></div>
      </div>
      <div class="macro">
        <span class="label">Calories</span>
        <div class="stat">
          <span class="big">${fmt(t.kcal)}</span><span class="of">/ ${kcalMin}–${kcalMax}</span>
          <span class="left ${status === 'under' ? 'muted' : `${status}-text`}">${kcalMsg}</span>
        </div>
        <div class="bar ${status}"><span style="width:${pct(t.kcal, kcalMax)}%"></span></div>
      </div>
    </div>

    <button class="primary" data-action="scan-start">📷 Scan a barcode</button>

    <form class="card" data-form="meal">
      <h2>Add meal</h2>
      <label class="field">Name <input name="name" required placeholder="e.g. Chicken and rice"></label>
      <div class="grid2">
        <label class="field">Calories <input name="kcal" type="number" inputmode="numeric" min="0" required></label>
        <label class="field">Protein (g) <input name="protein" type="number" inputmode="decimal" step="any" min="0" required></label>
      </div>
      <button class="primary">Add</button>
    </form>

    ${quickAddView()}

    <h2>Eaten ${S.date === today() ? 'today' : fmtDate(S.date)}</h2>
    <div class="card">
      ${
        todays.map((m) => `
          <div class="item">
            <div><b>${esc(m.name)}</b><div class="muted">${fmt(m.kcal)} kcal · ${fmt(m.protein)} g protein</div></div>
            <div class="actions"><button class="small danger" data-action="del-meal" data-id="${m.id}" aria-label="Delete">✕</button></div>
          </div>`).join('') || '<p class="muted">Nothing yet.</p>'
      }
    </div>

    ${bodyweightView()}
  `;
}

function bodyweightView() {
  const entry = S.weights.find((w) => w.date === S.date);
  const { thisWeek, lastWeek } = weightTrend(S.weights, S.date);
  const diff = thisWeek != null && lastWeek != null ? thisWeek - lastWeek : null;
  return `
    <h2>Bodyweight</h2>
    <form class="card" data-form="weight">
      <div class="row">
        <input name="lbs" type="number" inputmode="decimal" step="any" min="0" required
          placeholder="lbs" value="${entry?.lbs ?? ''}" aria-label="Bodyweight in lbs">
        <button class="primary">${entry ? 'Update' : 'Save'}</button>
      </div>
      <p>7-day average: <b>${thisWeek == null ? '–' : `${fmt(thisWeek)} lb`}</b>
        ${diff == null ? '' : `<span class="${diff <= 0 ? 'ok-text' : 'under-text'}">(${diff > 0 ? '+' : ''}${fmt(diff)} vs the week before)</span>`}</p>
      <p class="muted">Weigh in the morning. Daily numbers bounce around; watch the average.</p>
      ${S.weights.slice(0, 7).map((w) => `
        <div class="item">
          <div>${fmtDate(w.date)}: <b>${fmt(w.lbs)} lb</b></div>
          <div class="actions"><button type="button" class="small danger" data-action="del-weight" data-id="${w.id}" aria-label="Delete">✕</button></div>
        </div>`).join('')}
    </form>`;
}

async function saveWeight(form) {
  // id = date, so there's one weigh-in per day and saving again overwrites it.
  await db.put('weights', { id: S.date, date: S.date, lbs: num(new FormData(form).get('lbs')) });
  toast('Weight saved');
  await reload();
}

function quickAddView() {
  const past = pastMeals(S.meals).slice(0, 20);
  if (!past.length) return '';
  return `
    <h2>Quick add</h2>
    <div class="chips">
      ${past.map((m, i) => `
        <button data-action="quick-meal" data-i="${i}">
          ${esc(m.name)}<small>${fmt(m.kcal)} kcal · ${fmt(m.protein)} g</small>
        </button>`).join('')}
    </div>`;
}

const addMeal = (m) =>
  db.put('meals', { id: uid(), createdAt: Date.now(), date: S.date, ...m });

async function saveMeal(form) {
  const f = new FormData(form);
  await addMeal({ name: f.get('name').trim(), kcal: num(f.get('kcal')), protein: num(f.get('protein')) });
  toast('Meal added');
  await reload();
}

// ---------- Barcode scanner ----------
// A full-screen layer outside <main>, so re-drawing the page never kills the camera.
const scan = { status: 'off', product: null, grams: 100, error: '', ctrl: null };

function renderScanner() {
  const el = $('#scanner');
  el.hidden = scan.status === 'off';
  if (scan.status === 'off') return (el.innerHTML = '');
  const typeIt = `
    <form data-form="barcode" class="row">
      <input name="code" inputmode="numeric" required placeholder="Or type the number" aria-label="Barcode number">
      <button>Look up</button>
    </form>`;
  const body = {
    camera: `<h2>Scan a barcode</h2><video id="scan-video" playsinline muted></video><p class="muted">Hold the barcode inside the frame.</p>${typeIt}`,
    loading: '<h2>Looking it up…</h2>',
    found: scan.status === 'found' ? scanFoundView() : '', // only built when there's a product
    missing: `<h2>Not found</h2><p>This one isn't in the Open Food Facts database (or has no calorie info). Add it by hand once and it'll be in Quick add after that.</p>${typeIt}`,
    error: `<h2>Can't scan</h2><p class="over-text">${esc(scan.error)}</p>${typeIt}`,
  }[scan.status];
  el.innerHTML = `<div class="card">${body}<button type="button" data-action="scan-close">${scan.status === 'found' ? 'Cancel' : 'Close'}</button></div>`;
}

function scanFoundView() {
  const p = scan.product;
  const t = forGrams(p, scan.grams);
  return `
    <h2>${esc(p.name)}</h2>
    <p class="muted">Per 100 g: ${fmt(p.kcal100)} kcal · ${fmt(p.protein100 ?? 0)} g protein${p.servingLabel ? ` · 1 serving = ${esc(p.servingLabel)}` : ''}</p>
    <form data-form="scan-add">
      <label class="field">How much did you eat? (grams)
        <input name="grams" type="number" inputmode="decimal" step="any" min="1" required value="${scan.grams}" data-input="grams">
      </label>
      <p id="scan-totals"><b>${t.kcal} kcal · ${t.protein} g protein</b></p>
      <button class="primary">Add meal</button>
    </form>`;
}

const scanError = (err) =>
  !navigator.onLine
    ? 'No internet. Scanning needs a connection.'
    : err.name === 'NotAllowedError'
      ? 'Camera access is blocked. Allow it for this site in your browser settings, or type the number below.'
      : err.message;

async function startScan() {
  scan.ctrl = new AbortController();
  scan.status = 'camera';
  renderScanner();
  try {
    const code = await scanBarcode($('#scan-video'), scan.ctrl.signal);
    if (code) await lookupBarcode(code);
  } catch (err) {
    if (scan.status !== 'camera') return; // closed, or already looking something up
    scan.status = 'error';
    scan.error = scanError(err);
    renderScanner();
  }
}

async function lookupBarcode(code) {
  scan.ctrl?.abort(); // typed it in while the camera was on: turn the camera off
  scan.status = 'loading';
  renderScanner();
  try {
    const product = await lookupProduct(String(code).trim());
    if (scan.status !== 'loading') return; // closed while waiting
    if (product?.kcal100 == null) {
      scan.status = 'missing';
    } else {
      scan.product = product;
      scan.grams = product.servingG ?? 100;
      scan.status = 'found';
    }
  } catch (err) {
    if (scan.status !== 'loading') return;
    scan.status = 'error';
    scan.error = scanError(err);
  }
  renderScanner();
}

async function addScanned(form) {
  const grams = num(new FormData(form).get('grams'));
  const t = forGrams(scan.product, grams);
  await addMeal({ name: `${scan.product.name} (${fmt(grams)} g)`, kcal: t.kcal, protein: t.protein });
  scan.status = 'off';
  renderScanner();
  toast('Meal added');
  await reload();
}

// ---------- Settings tab ----------
function settingsView() {
  const s = S.settings;
  return `
    <h1>Settings</h1>
    <form class="card" data-form="settings">
      <h2>Daily targets</h2>
      <label class="field">Protein (g) <input name="proteinTarget" type="number" inputmode="numeric" min="0" required value="${s.proteinTarget}"></label>
      <div class="grid2">
        <label class="field">Calories min <input name="kcalMin" type="number" inputmode="numeric" min="0" required value="${s.kcalMin}"></label>
        <label class="field">Calories max <input name="kcalMax" type="number" inputmode="numeric" min="0" required value="${s.kcalMax}"></label>
      </div>
      <button class="primary">Save targets</button>
    </form>

    <div class="card">
      <h2>Backup</h2>
      <p class="muted">Your data lives only on this phone. Export now and then, and keep the file somewhere safe (Drive, email to yourself).</p>
      <div class="row">
        <button data-action="export">Export</button>
        <!-- A <label> wrapping a hidden file input acts as the "Import" button. -->
        <label class="btn-like">Import<input type="file" accept="application/json,.json" data-change="import" hidden></label>
      </div>
      <p class="muted">Import replaces everything on this phone with the file's contents.</p>
    </div>
  `;
}

async function saveSettings(form) {
  const f = new FormData(form);
  const kcalMin = num(f.get('kcalMin'));
  const kcalMax = num(f.get('kcalMax'));
  if (kcalMin > kcalMax) return toast('Calories min must be ≤ max');
  await db.put('settings', { ...S.settings, proteinTarget: num(f.get('proteinTarget')), kcalMin, kcalMax });
  toast('Targets saved');
  await reload();
}

async function exportData() {
  const json = JSON.stringify(await db.exportAll(), null, 2);
  const name = `gym-log-${today()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  // On phones, the share sheet is the reliable way to save a file (Files, Drive, email…).
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // you closed the share sheet
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000); // give the download a moment to start
}

async function importData(input) {
  const file = input.files[0];
  input.value = ''; // so picking the same file again still fires "change"
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!confirm('Replace ALL data on this phone with this backup?')) return;
    await db.importAll(data);
    S.exId = undefined;
    S.day = null;
    toast('Backup imported');
    await reload();
  } catch (err) {
    alert(`Import failed: ${err.message}`);
  }
}

// ---------- Rest timer ----------
// Counts down to a fixed end time (not "seconds left"), so it stays right even if
// the phone throttles the page. Note: while the screen is locked, the beep waits until you unlock.
const timer = { endAt: 0, total: 1, interval: null, done: false, lastSeconds: 90 };
let audio;

const secondsLeft = () => Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000));
const progressPct = () => Math.max(0, ((timer.endAt - Date.now()) / timer.total) * 100);
const clockText = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function renderTimer() {
  const el = $('#timer');
  el.hidden = S.tab !== 'workout';
  el.classList.toggle('done', timer.done);
  if (timer.interval) {
    el.innerHTML = `
      <i class="progress" style="width:${progressPct()}%"></i>
      <span class="clock">${clockText(secondsLeft())}</span>
      <button data-action="timer-add">+30s</button>
      <button data-action="timer-stop">Skip</button>`;
  } else if (timer.done) {
    el.innerHTML = `<span class="clock">Rest done</span><button data-action="timer-stop">OK</button>`;
  } else {
    el.innerHTML = `
      <span class="label">Rest</span>
      ${[60, 90, 120, 180].map((s) => `<button data-action="timer-start" data-s="${s}">${s < 120 ? `${s}s` : `${s / 60}m`}</button>`).join('')}`;
  }
}

// Called from a tap (a preset button or Save), so phones allow the sound.
function startTimer(seconds) {
  audio ??= new AudioContext();
  audio.resume();
  clearInterval(timer.interval);
  timer.lastSeconds = seconds; // Save reuses the last preset you picked
  timer.total = seconds * 1000;
  timer.endAt = Date.now() + timer.total;
  timer.done = false;
  timer.interval = setInterval(tick, 250);
  renderTimer();
}

function tick() {
  const left = secondsLeft();
  // Only update the text each tick; rebuilding the buttons would eat your taps.
  const clock = $('#timer .clock');
  if (clock) clock.textContent = clockText(left);
  const bar = $('#timer .progress');
  if (bar) bar.style.width = `${progressPct()}%`;
  if (left > 0) return;
  clearInterval(timer.interval);
  timer.interval = null;
  timer.done = true;
  navigator.vibrate?.([300, 150, 300]); // Android only; iPhones ignore this
  beep();
  renderTimer();
}

function beep() {
  if (!audio) return;
  for (const at of [0, 0.3]) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.3;
    osc.connect(gain).connect(audio.destination);
    osc.start(audio.currentTime + at);
    osc.stop(audio.currentTime + at + 0.15);
  }
}

// ---------- Wiring ----------
const views = { workout: workoutView, history: historyView, plan: planView, meals: mealsView, settings: settingsView };

// Buttons carry data-action="name"; one listener handles them all ("event delegation").
const actions = {
  tab: (b) => {
    S.tab = b.dataset.tab;
    render();
    scrollTo(0, 0);
  },
  day: (b) => {
    S.day = b.dataset.day;
    S.exId = undefined;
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
    S.tab = 'workout';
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
  'plan-edit': (b) => {
    S.planEdit = b.dataset.id;
    render();
  },
  'plan-add': (b) => {
    S.planEdit = `new:${b.dataset.day}`;
    render();
  },
  'plan-cancel': () => {
    S.planEdit = null;
    render();
  },
  'plan-del': async (b) => {
    if (!confirm('Delete this exercise from the plan? Your logged history stays.')) return;
    await db.del('exercises', b.dataset.id);
    if (S.exId === b.dataset.id) S.exId = undefined;
    S.planEdit = null;
    await reload();
  },
  'plan-move': async (b) => {
    // Swap order with the neighbour in the same day.
    const e = S.exercises.find((x) => x.id === b.dataset.id);
    const same = S.exercises.filter((x) => x.day === e.day);
    const other = same[same.indexOf(e) + Number(b.dataset.dir)];
    if (!other) return;
    await db.putMany('exercises', [
      { ...e, order: other.order },
      { ...other, order: e.order },
    ]);
    await reload();
  },
  'quick-meal': async (b) => {
    const m = pastMeals(S.meals)[Number(b.dataset.i)];
    await addMeal(m);
    toast(`Added ${m.name}`);
    await reload();
  },
  'del-meal': async (b) => {
    if (!confirm('Delete this meal?')) return;
    await db.del('meals', b.dataset.id);
    await reload();
  },
  export: exportData,
  'scan-start': startScan,
  'scan-close': () => {
    scan.ctrl?.abort();
    scan.status = 'off';
    renderScanner();
  },
  'del-weight': async (b) => {
    if (!confirm('Delete this weigh-in?')) return;
    await db.del('weights', b.dataset.id);
    await reload();
  },
  'timer-start': (b) => startTimer(Number(b.dataset.s)),
  'timer-add': () => {
    timer.endAt += 30_000;
    timer.total += 30_000;
    tick();
  },
  'timer-stop': () => {
    clearInterval(timer.interval);
    timer.interval = null;
    timer.done = false;
    renderTimer();
  },
};

const forms = { log: saveLog, plan: savePlan, meal: saveMeal,
  barcode: (form) => lookupBarcode(new FormData(form).get('code')),
  'scan-add': addScanned, weight: saveWeight, settings: saveSettings };

const changes = {
  date: (el) => {
    S.date = el.value || today();
    S.day = null;
    S.exId = undefined;
    render();
  },
  import: importData,
  'pain-only': (el) => {
    S.painOnly = el.checked;
    render();
  },
};

function render() {
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  $('#main').innerHTML = views[S.tab]();
  renderTimer();
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (b) actions[b.dataset.action]?.(b);
});
document.addEventListener('submit', (e) => {
  e.preventDefault(); // stop the browser from reloading the page
  forms[e.target.dataset.form]?.(e.target);
});
// Live kcal/protein as you change the grams on a scanned product.
document.addEventListener('input', (e) => {
  if (e.target.dataset.input !== 'grams' || !scan.product) return;
  scan.grams = num(e.target.value) ?? 0;
  const t = forGrams(scan.product, scan.grams);
  $('#scan-totals').innerHTML = `<b>${t.kcal} kcal · ${t.protein} g protein</b>`;
});

// Remember which History days are open. "toggle" doesn't bubble, so listen in the capture phase (true).
document.addEventListener(
  'toggle',
  (e) => {
    const date = e.target.dataset?.date;
    if (!date) return;
    if (e.target.open) S.histOpen.add(date);
    else S.histOpen.delete(date);
  },
  true,
);
document.addEventListener('change', (e) => {
  const c = e.target.dataset.change;
  if (c) changes[c]?.(e.target);
});

reload();

// Offline support + install. Relative path so it also works under /gym-log/ on GitHub Pages.
navigator.serviceWorker?.register('./sw.js');
// Ask the browser not to auto-clear our data when the phone is low on space.
navigator.storage?.persist?.();
