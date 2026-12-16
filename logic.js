// Pure functions: no database, no page. That's what makes them easy to test.

export const DAYS = ['push', 'pull', 'legs'];
export const DAY_LABEL = { push: 'Push', pull: 'Pull', legs: 'Legs', paused: 'Paused' };

// Simple unique id. (crypto.randomUUID only works on https/localhost.)
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Dates are stored as 'YYYY-MM-DD' strings in local time, so they sort and compare as text.
export function toDateStr(d) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return toDateStr(new Date(y, m - 1, d + n));
}

// Newest first: by date, then by when the row was created.
export const newestFirst = (a, b) =>
  b.date.localeCompare(a.date) || (b.createdAt ?? 0) - (a.createdAt ?? 0);

// Double progression: once every planned set hits the top of the rep range, add weight.
// A blank set counts as a miss, so logging 1 good set doesn't trigger "Add weight".
export function nextTimeHint(reps, exercise) {
  for (let i = 0; i < exercise.sets; i++) {
    const r = reps[i];
    if (r == null || !(r >= exercise.maxReps)) return 'Same weight';
  }
  return 'Add weight';
}

// Rotation Push → Pull → Legs → Push … The 4-days-a-week pattern falls out of this:
// whatever you did last, the next day in the cycle comes next.
// If the last session was today, stay on it (you're mid-workout).
export function suggestDay(logs, today) {
  const last = [...logs].sort(newestFirst).find((l) => DAYS.includes(l.day));
  if (!last) return 'push';
  if (last.date === today) return last.day;
  return DAYS[(DAYS.indexOf(last.day) + 1) % DAYS.length];
}

// Most recent row for this exercise before `date` (so today's own row isn't "last time").
export function lastTime(logs, exerciseId, date) {
  return [...logs]
    .sort(newestFirst)
    .find((l) => l.exerciseId === exerciseId && l.date < date);
}

export function dayTotals(meals, date) {
  return meals
    .filter((m) => m.date === date)
    .reduce((t, m) => ({ kcal: t.kcal + m.kcal, protein: t.protein + m.protein }), {
      kcal: 0,
      protein: 0,
    });
}

// One entry per meal name (latest numbers win), most recently eaten first.
export function pastMeals(meals) {
  const seen = new Map();
  for (const m of [...meals].sort(newestFirst)) {
    const key = m.name.trim().toLowerCase();
    if (!seen.has(key)) seen.set(key, { name: m.name, kcal: m.kcal, protein: m.protein });
  }
  return [...seen.values()];
}

export function kcalStatus(kcal, min, max) {
  if (kcal < min) return 'under';
  if (kcal > max) return 'over';
  return 'ok';
}

// Daily bodyweight jumps around with water and food. A 7-day average shows the real trend.
export function weightTrend(weights, date) {
  const avg = (from, to) => {
    const xs = weights.filter((w) => w.date >= from && w.date <= to).map((w) => w.lbs);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  };
  return {
    thisWeek: avg(addDays(date, -6), date),
    lastWeek: avg(addDays(date, -13), addDays(date, -7)),
  };
}

// ---------- Guided workout ----------

// An exercise counts as done today once every planned set has reps.
export const isComplete = (log, exercise) =>
  !!log && Array.from({ length: exercise.sets }, (_, i) => log.reps[i]).every((r) => r != null);

// The plan order is a guide: "next up" is the first exercise not finished yet,
// so anything you skipped (machine taken) comes back around.
export function nextUp(exercises, todaysLogs) {
  return exercises.find((e) => !isComplete(todaysLogs.find((l) => l.exerciseId === e.id), e));
}

// Food labels give nutrition per 100 g; scale it to what you actually ate.
export function forGrams(product, grams) {
  const f = grams / 100;
  return {
    kcal: Math.round(product.kcal100 * f),
    protein: Math.round((product.protein100 ?? 0) * f * 10) / 10,
  };
}

// ---------- Personal records ----------

const topReps = (log) => Math.max(-1, ...log.reps.filter((r) => r != null));

// Which logs set a personal record? Returns Map(logId -> { kind, text }).
// - Heavier than ever (with at least one set done), or
// - same top weight, but more reps in a set than ever at that weight.
// Bodyweight moves (plank, crunches: weight 0) only count reps.
// Your first log of an exercise isn't a PR: there's nothing to beat yet.
// One pass, oldest to newest, so it stays fast after years of logs.
export function findPRs(logs) {
  const prs = new Map();
  const best = new Map(); // exerciseId -> { maxWeight, repsAt: Map(weight -> most reps) }
  for (const log of [...logs].sort((a, b) => newestFirst(b, a))) {
    const reps = topReps(log);
    if (reps < 0) continue;
    const weight = log.weight ?? 0;
    const b = best.get(log.exerciseId);
    if (!b) {
      best.set(log.exerciseId, { maxWeight: weight, repsAt: new Map([[weight, reps]]) });
      continue;
    }
    if (weight > b.maxWeight) {
      prs.set(log.id, { kind: 'weight', text: `Heaviest yet: ${weight} lb × ${reps}` });
    } else if (weight === b.maxWeight && reps > (b.repsAt.get(weight) ?? -1)) {
      prs.set(log.id, { kind: 'reps', text: weight ? `Most reps at ${weight} lb: ${reps}` : `Most reps yet: ${reps}` });
    }
    b.maxWeight = Math.max(b.maxWeight, weight);
    b.repsAt.set(weight, Math.max(b.repsAt.get(weight) ?? -1, reps));
  }
  return prs;
}
