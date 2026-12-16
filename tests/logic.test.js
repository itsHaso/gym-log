import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  dayTotals,
  forGrams,
  isComplete,
  kcalStatus,
  lastTime,
  nextTimeHint,
  nextUp,
  findPRs,
  pastMeals,
  suggestDay,
  weightTrend,
} from '../logic.js';

const incline = { sets: 3, maxReps: 10 };

test('nextTimeHint: add weight only when every planned set hits max', () => {
  assert.equal(nextTimeHint([10, 10, 10], incline), 'Add weight');
  assert.equal(nextTimeHint([12, 11, 10], incline), 'Add weight');
  assert.equal(nextTimeHint([10, 10, 9], incline), 'Same weight');
});

test('nextTimeHint: a blank set counts as a miss', () => {
  assert.equal(nextTimeHint([10, null, 10], incline), 'Same weight');
  assert.equal(nextTimeHint([10], incline), 'Same weight');
});

test('nextTimeHint: respects the planned set count', () => {
  assert.equal(nextTimeHint([12, 12], { sets: 2, maxReps: 12 }), 'Add weight');
});

const log = (date, day, extra = {}) => ({ date, day, exerciseId: 'x', ...extra });

test('suggestDay: starts on push', () => {
  assert.equal(suggestDay([], '2026-12-15'), 'push');
});

test('suggestDay: next in the cycle after the last session', () => {
  assert.equal(suggestDay([log('2026-12-14', 'push')], '2026-12-15'), 'pull');
  assert.equal(suggestDay([log('2026-12-14', 'pull')], '2026-12-15'), 'legs');
  assert.equal(suggestDay([log('2026-12-14', 'legs')], '2026-12-15'), 'push');
});

test('suggestDay: P, Pu, L, P then next week picks up at Pull', () => {
  const week = [
    log('2026-12-07', 'push'),
    log('2026-12-08', 'pull'),
    log('2026-12-10', 'legs'),
    log('2026-12-11', 'push'),
  ];
  assert.equal(suggestDay(week, '2026-12-14'), 'pull');
});

test('suggestDay: stays on today if you already logged today', () => {
  assert.equal(suggestDay([log('2026-12-14', 'push'), log('2026-12-15', 'pull')], '2026-12-15'), 'pull');
});

test('lastTime: newest row before the given date', () => {
  const logs = [
    log('2026-12-01', 'push', { weight: 30 }),
    log('2026-12-08', 'push', { weight: 35 }),
    log('2026-12-15', 'push', { weight: 40 }),
  ];
  assert.equal(lastTime(logs, 'x', '2026-12-15').weight, 35);
  assert.equal(lastTime(logs, 'other', '2026-12-15'), undefined);
});

test('dayTotals: sums only that day', () => {
  const meals = [
    { date: '2026-12-15', kcal: 500, protein: 40 },
    { date: '2026-12-15', kcal: 700, protein: 55 },
    { date: '2026-12-14', kcal: 900, protein: 10 },
  ];
  assert.deepEqual(dayTotals(meals, '2026-12-15'), { kcal: 1200, protein: 95 });
});

test('pastMeals: one per name, latest numbers, most recent first', () => {
  const meals = [
    { date: '2026-12-10', name: 'Chicken rice', kcal: 600, protein: 50 },
    { date: '2026-12-14', name: 'chicken rice ', kcal: 650, protein: 52 },
    { date: '2026-12-12', name: 'Shake', kcal: 200, protein: 40 },
  ];
  assert.deepEqual(pastMeals(meals), [
    { name: 'chicken rice ', kcal: 650, protein: 52 },
    { name: 'Shake', kcal: 200, protein: 40 },
  ]);
});

test('kcalStatus', () => {
  assert.equal(kcalStatus(2000, 2300, 2400), 'under');
  assert.equal(kcalStatus(2350, 2300, 2400), 'ok');
  assert.equal(kcalStatus(2500, 2300, 2400), 'over');
});

test('addDays crosses month and year', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('weightTrend: 7-day averages', () => {
  const weights = [
    { date: '2026-12-02', lbs: 198 },
    { date: '2026-12-05', lbs: 197 },
    { date: '2026-12-10', lbs: 196 },
    { date: '2026-12-15', lbs: 195 },
  ];
  assert.deepEqual(weightTrend(weights, '2026-12-15'), { thisWeek: 195.5, lastWeek: 197.5 });
  assert.deepEqual(weightTrend([], '2026-12-15'), { thisWeek: null, lastWeek: null });
});

const plan = [
  { id: 'a', sets: 3 },
  { id: 'b', sets: 3 },
  { id: 'c', sets: 2 },
];

test('isComplete: every planned set needs reps', () => {
  assert.equal(isComplete({ reps: [10, 10, 9] }, plan[0]), true);
  assert.equal(isComplete({ reps: [10, null, 9] }, plan[0]), false);
  assert.equal(isComplete({ reps: [10] }, plan[0]), false);
  assert.equal(isComplete(undefined, plan[0]), false);
});

test('nextUp: first unfinished in plan order', () => {
  assert.equal(nextUp(plan, []).id, 'a');
  assert.equal(nextUp(plan, [{ exerciseId: 'a', reps: [8, 8, 8] }]).id, 'b');
});

test('nextUp: a skipped exercise comes back after doing a later one', () => {
  // "a" was taken, so you did "b" first: next up is "a" again.
  assert.equal(nextUp(plan, [{ exerciseId: 'b', reps: [8, 8, 8] }]).id, 'a');
  // Half-done counts as not finished.
  assert.equal(nextUp(plan, [{ exerciseId: 'a', reps: [8, null, null] }]).id, 'a');
});

test('nextUp: undefined when everything is done', () => {
  const logs = [
    { exerciseId: 'a', reps: [8, 8, 8] },
    { exerciseId: 'b', reps: [8, 8, 8] },
    { exerciseId: 'c', reps: [8, 8] },
  ];
  assert.equal(nextUp(plan, logs), undefined);
});

test('forGrams: scales per-100 g values to the portion', () => {
  assert.deepEqual(forGrams({ kcal100: 539, protein100: 6.3 }, 15), { kcal: 81, protein: 0.9 });
  assert.deepEqual(forGrams({ kcal100: 100, protein100: null }, 250), { kcal: 250, protein: 0 });
});

const lift = (id, date, weight, reps) => ({ id, date, createdAt: 0, exerciseId: 'x', weight, reps });

test('findPRs: first log of an exercise is not a PR', () => {
  assert.equal(findPRs([lift('a', '2026-12-01', 30, [10, 9, 8])]).size, 0);
});

test('findPRs: heavier than ever', () => {
  const prs = findPRs([lift('a', '2026-12-01', 30, [10, 10, 10]), lift('b', '2026-12-08', 35, [8, 7, 6])]);
  assert.deepEqual(prs.get('b'), { kind: 'weight', text: 'Heaviest yet: 35 lb × 8' });
});

test('findPRs: same top weight, more reps', () => {
  const prs = findPRs([lift('a', '2026-12-01', 35, [8, 7, 6]), lift('b', '2026-12-08', 35, [9, 8, 8])]);
  assert.deepEqual(prs.get('b'), { kind: 'reps', text: 'Most reps at 35 lb: 9' });
});

test('findPRs: lighter, or fewer reps, is not a PR', () => {
  const prs = findPRs([
    lift('a', '2026-12-01', 35, [10, 9, 9]),
    lift('b', '2026-12-08', 30, [12, 12, 12]),
    lift('c', '2026-12-15', 35, [10, 8, 8]),
  ]);
  assert.equal(prs.size, 0);
});

test('findPRs: order is by date, not by list order', () => {
  const prs = findPRs([lift('b', '2026-12-08', 35, [8]), lift('a', '2026-12-01', 30, [10])]);
  assert.ok(prs.has('b'));
  assert.ok(!prs.has('a'));
});

test('findPRs: bodyweight moves compare reps (plank seconds)', () => {
  const prs = findPRs([lift('a', '2026-12-01', 0, [40, 35, 30]), lift('b', '2026-12-08', null, [45, 40, 30])]);
  assert.deepEqual(prs.get('b'), { kind: 'reps', text: 'Most reps yet: 45' });
});

test('findPRs: a log with no sets yet is skipped', () => {
  const prs = findPRs([lift('a', '2026-12-01', 30, [10]), lift('b', '2026-12-08', 50, [null, null, null])]);
  assert.equal(prs.size, 0);
});

test('findPRs: separate per exercise', () => {
  const prs = findPRs([
    lift('a', '2026-12-01', 100, [10]),
    { ...lift('b', '2026-12-08', 20, [10]), exerciseId: 'y' },
    { ...lift('c', '2026-12-15', 25, [10]), exerciseId: 'y' },
  ]);
  assert.deepEqual([...prs.keys()], ['c']);
});
