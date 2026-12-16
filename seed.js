// Starting plan and targets, written to the database on first launch only.
// After that, edit them in the app (Plan and Settings tabs).

// [name, sets, minReps, maxReps, note]
const PLAN = {
  push: [
    ['Incline dumbbell press', 3, 6, 10, 'Bench ~30°, elbows slightly tucked, stop short of pain'],
    ['Flat press machine', 3, 8, 12, ''],
    ['Pec fly', 3, 12, 15, ''],
    ['Cable lateral raises', 3, 12, 20, ''],
    ['Face pulls', 3, 12, 15, ''],
    ['Tricep pushdown', 3, 10, 15, ''],
    ['Skull crushers', 2, 10, 12, 'Swap for overhead cable extension if elbow acts up'],
  ],
  pull: [
    ['Weighted pull-ups', 3, 8, 12, 'Log added weight only'],
    ['Cable row', 3, 12, 12, ''],
    ['Hammer row', 3, 12, 12, ''],
    ['Straight-leg deadlift', 3, 8, 12, ''],
    ['Hammer curls', 3, 12, 12, ''],
    ['Cable curls', 3, 12, 12, ''],
    ['Preacher curls', 3, 12, 12, ''],
    ['Lat pulldown', 3, 12, 12, 'Optional'],
    ['Reverse pec deck', 3, 12, 12, ''],
  ],
  legs: [
    ['Hack squat', 3, 12, 12, ''],
    ['Leg press', 3, 12, 12, ''],
    ['Abductor', 3, 12, 12, ''],
    ['Adductor', 3, 12, 12, ''],
    ['Leg extension', 3, 12, 12, ''],
    ['Leg curl', 3, 12, 12, ''],
    ['Seated calf raise', 3, 12, 12, ''],
    ['Crunches', 3, 15, 20, ''],
    ['Plank', 3, 30, 60, 'Reps = seconds'],
    ['Twist machine', 3, 12, 15, ''],
  ],
  paused: [
    ['Shoulder press', 3, 8, 12, 'Paused 4 weeks. Bring back light once the shoulder calms down'],
  ],
};

export function seedExercises() {
  let order = 0;
  return Object.entries(PLAN).flatMap(([day, rows]) =>
    rows.map(([name, sets, minReps, maxReps, note]) => ({
      id: `seed-${order}`,
      day,
      name,
      sets,
      minReps,
      maxReps,
      note,
      order: order++,
    })),
  );
}

export const defaultSettings = {
  id: 'settings',
  proteinTarget: 180,
  kcalMin: 2300,
  kcalMax: 2400,
};
