import { describe, expect, it } from 'vitest';
import type { ExerciseLog, Load } from '../data/types';
import { buildSeed } from '../data/seed';
import { addDays } from './dates';
import { computeFlagState, dropBackTo, flagHint, formatLoad, liftSummary, slotLogs, stateForSlot } from './flags';

const ps = (value: number): Load => ({ value, mode: 'per-side' });
const T0 = '2026-11-09';
let n = 0;

/** One session. `loads` defaults to the same weight for every set. */
function log(date: string, load: Load | Load[], reps: number[], o: Partial<ExerciseLog> = {}): ExerciseLog {
  const loads = Array.isArray(load) ? load : reps.map(() => load);
  return {
    id: `l${++n}`,
    workoutId: 'w',
    date,
    dayId: 'day1',
    exerciseId: 'x',
    targetSets: o.targetSets ?? reps.length,
    targetReps: 10,
    sets: reps.map((r, i) => ({ load: loads[i], reps: r, at: n * 100 + i })),
    ...o,
  };
}
const week = (i: number) => addDays(T0, 7 * i);
const base45 = { load: ps(45), date: T0 };
const base50 = { load: ps(50), date: T0 };

describe('acceptance checks', () => {
  it('#2 hit 10,10,10,10 twice in a row at 45/45 → 🟢 Up it', () => {
    const logs = [log(week(0), ps(45), [10, 10, 10, 10]), log(week(1), ps(45), [10, 10, 10, 10])];
    const one = computeFlagState(base45, logs.slice(0, 1), week(0));
    expect(one.flag).toBe(null);
    expect(one.streak).toBe(1);
    expect(computeFlagState(base45, logs, week(1)).flag).toBe('up');
  });

  it('#3 log 50/50 with 10,10,9,8 → 🔵 Attempting', () => {
    const st = computeFlagState(base45, [log(week(0), ps(50), [10, 10, 9, 8])], week(0));
    expect(st.flag).toBe('attempting');
    expect(st.working).toEqual(ps(50));
    expect(st.owned).toEqual(ps(45));
  });

  it('#4 try 55/55 with set 1 at 7 → drops back to 50/50; undo keeps 55/55', () => {
    const st = computeFlagState(base50, [], T0);
    const set1 = [{ load: ps(55), reps: 7, at: 1 }];
    expect(dropBackTo(st, set1, 10)).toEqual(ps(50));
    expect(formatLoad(dropBackTo(st, set1, 10))).toBe('50/50');

    // Finished at 50/50 after the drop-back: nothing changes.
    const dropped = log(T0, [ps(55), ps(50), ps(50), ps(50)], [7, 10, 10, 10]);
    expect(computeFlagState(base50, [dropped], T0).working).toEqual(ps(50));

    // Undo: kept pushing at 55/55 → counts as a real attempt.
    const undone = log(T0, ps(55), [7, 8, 7, 6], { keepHeavier: true });
    const st2 = computeFlagState(base50, [undone], T0);
    expect(st2.working).toEqual(ps(55));
    expect(st2.flag).toBe('attempting');
  });

  it('#5 new weight, set 1 at 10, later sets short → stays at new weight, 🔵 Attempting', () => {
    const st = computeFlagState(base50, [log(T0, ps(55), [10, 10, 7, 6])], T0);
    expect(st.working).toEqual(ps(55));
    expect(st.flag).toBe('attempting');
    expect(dropBackTo(computeFlagState(base50, [], T0), [{ load: ps(55), reps: 10, at: 1 }], 10)).toBe(null);
  });

  it('#6a 4 Attempting sessions with flat reps → 🟠 Stalled', () => {
    const logs = [27, 26, 27, 27].map((_, i) => log(week(i), ps(55), [10, 10, 7]));
    logs[1] = log(week(1), ps(55), [10, 9, 7]);
    logs[3] = log(week(3), ps(55), [10, 9, 8]);
    const three = computeFlagState(base50, logs.slice(0, 3), week(2));
    expect(three.flag).toBe('attempting');
    const st = computeFlagState(base50, logs, week(3));
    expect(st.flag).toBe('stalled');
  });

  it('#6a a new rep best clears the stall', () => {
    const logs = [
      log(week(0), ps(55), [10, 10, 7]),
      log(week(1), ps(55), [10, 9, 7]),
      log(week(2), ps(55), [10, 10, 7]),
      log(week(3), ps(55), [10, 10, 8]), // 28 > 27
    ];
    expect(computeFlagState(base50, logs, week(3)).flag).toBe('attempting');
  });

  it('#6b (revised): time on a weight never causes Stalled — the 28-day rule was cut', () => {
    const logs = [log(T0, ps(55), [10, 10, 7])];
    expect(computeFlagState(base50, logs, addDays(T0, 60)).flag).toBe('attempting');
  });

  it('weekly rep gains never show Stalled', () => {
    const logs = [5, 6, 7, 8, 9].map((r, i) => log(week(i), ps(55), [10, 10, r]));
    expect(computeFlagState(base50, logs, week(4)).flag).toBe('attempting');
  });
});

describe('interview decisions', () => {
  it('Q1: Attempting → hit once → owned (no flag) → hit again → Up it', () => {
    const logs = [log(week(0), ps(55), [10, 10, 8]), log(week(1), ps(55), [10, 10, 10]), log(week(2), ps(55), [10, 10, 10])];
    expect(computeFlagState(base50, logs.slice(0, 1), week(0)).flag).toBe('attempting');
    const owned = computeFlagState(base50, logs.slice(0, 2), week(1));
    expect(owned.flag).toBe(null);
    expect(owned.owned).toEqual(ps(55));
    expect(computeFlagState(base50, logs, week(2)).flag).toBe('up');
  });

  it('Up it stays until a heavier weight is adopted, even after a miss', () => {
    const logs = [log(week(0), ps(45), [10, 10, 10]), log(week(1), ps(45), [10, 10, 10]), log(week(2), ps(45), [10, 9, 8])];
    const st = computeFlagState(base45, logs, week(2));
    expect(st.flag).toBe('up');
    expect(st.streak).toBe(0);
  });

  it('Up it never becomes Stalled, even after 28+ days', () => {
    const logs = [log(week(0), ps(45), [10, 10, 10]), log(week(1), ps(45), [10, 10, 10])];
    expect(computeFlagState(base45, logs, addDays(T0, 60)).flag).toBe('up');
  });

  it('missing after owning resets the streak but you still own the weight', () => {
    const logs = [log(week(0), ps(45), [10, 10, 10]), log(week(1), ps(45), [10, 10, 9])];
    const st = computeFlagState(base45, logs, week(1));
    expect(st.streak).toBe(0);
    expect(st.owned).toEqual(ps(45));
    expect(st.flag).toBe(null);
  });

  it('Q4: set 1 full but set 2 short at a new weight → drop back; Up it stays on', () => {
    const upLogs = [log(week(0), ps(50), [10, 10, 10]), log(week(1), ps(50), [10, 10, 10])];
    const up = computeFlagState(base50, upLogs, week(1));
    expect(up.flag).toBe('up');
    const soFar = [
      { load: ps(55), reps: 10, at: 1 },
      { load: ps(55), reps: 8, at: 2 },
    ];
    expect(dropBackTo(up, soFar, 10)).toEqual(ps(50));
    const bailed = log(week(2), [ps(55), ps(55), ps(50), ps(50)], [10, 8, 10, 10]);
    expect(computeFlagState(base50, [...upLogs, bailed], week(2)).flag).toBe('up');
  });

  it('Q4: no drop-back check after set 2', () => {
    const st = computeFlagState(base50, [], T0);
    const soFar = [10, 10, 6].map((reps, i) => ({ load: ps(55), reps, at: i }));
    expect(dropBackTo(st, soFar, 10)).toBe(null);
  });

  it('Q4: first session at new weight that hits every set → owned at once (streak 1)', () => {
    const st = computeFlagState(base50, [log(T0, ps(55), [10, 10, 10])], T0);
    expect(st.flag).toBe(null);
    expect(st.owned).toEqual(ps(55));
    expect(st.streak).toBe(1);
  });

  it('Q5: bodyweight lifts flag on reps alone', () => {
    const bw: Load = { value: 0, mode: 'bodyweight' };
    const logs = [log(week(0), bw, [10, 10, 10]), log(week(1), bw, [10, 10, 10])];
    expect(computeFlagState({ load: bw, date: T0 }, logs, week(1)).flag).toBe('up');
    expect(formatLoad(bw)).toBe('BW');
  });

  it('Q6b: tired day — short at working weight then lighter → miss, still own it', () => {
    const logs = [log(week(0), ps(50), [10, 10, 10]), log(week(1), [ps(50), ps(50), ps(40), ps(40)], [10, 7, 10, 10], { targetSets: 4 })];
    const st = computeFlagState(base50, logs, week(1));
    expect(st.streak).toBe(0);
    expect(st.working).toEqual(ps(50));
  });

  it('Q6b: whole session lighter → streak untouched', () => {
    const logs = [log(week(0), ps(50), [10, 10, 10]), log(week(1), ps(40), [10, 10, 10])];
    const st = computeFlagState(base50, logs, week(1));
    expect(st.streak).toBe(1);
    expect(st.working).toEqual(ps(50));
  });

  it('Q6 (revised): per-day sessions only for a slot with its own starting weight', () => {
    const d1 = [log(week(0), ps(50), [10, 10, 10, 10]), log(week(1), ps(50), [10, 10, 10, 10])];
    const d3 = [log(week(1), ps(50), [10, 10, 10, 10], { dayId: 'day3' })];
    const all = [...d1, ...d3];
    // No per-day start → all of the lift's sessions, on every day.
    expect(slotLogs(all, { id: 's', exerciseId: 'x', sets: 4, reps: 10 }, 'day3')).toHaveLength(3);
    // Per-day start → that day only.
    expect(slotLogs(all, { id: 's', exerciseId: 'x', sets: 4, reps: 10, start: ps(35) }, 'day3')).toHaveLength(1);
    expect(slotLogs(all, undefined, undefined)).toHaveLength(3);
  });

  it('Q6: Day 4 incline press keeps 35/35 even after Day 1 has history (stateForSlot)', () => {
    const seed = buildSeed(T0, 0);
    const ex = seed.exercises.find((e) => e.id === 'incline-press-machine')!;
    const d4slot = seed.routine.days.find((d) => d.id === 'day4')!.slots.find((s) => s.exerciseId === ex.id)!;
    const d1slot = seed.routine.days.find((d) => d.id === 'day1')!.slots.find((s) => s.exerciseId === ex.id)!;
    const d1 = [log(week(0), ps(50), [10, 10, 10, 10], { exerciseId: ex.id }), log(week(1), ps(50), [10, 10, 10, 10], { exerciseId: ex.id })];
    const day4 = stateForSlot(ex, d4slot, 'day4', d1, week(1));
    expect(day4.working).toEqual(ps(35));
    expect(day4.flag).toBe(null);
    expect(stateForSlot(ex, d1slot, 'day1', d1, week(1)).flag).toBe('up');
    // History (no slot/day) follows the heaviest working weight across both days.
    expect(stateForSlot(ex, undefined, undefined, d1, week(1)).working).toEqual(ps(50));
  });

  it('set on first log: first logged weight becomes the starting weight', () => {
    const st = computeFlagState({ load: null, date: T0 }, [], T0);
    expect(st.working).toBe(null);
    const st2 = computeFlagState({ load: null, date: T0 }, [log(T0, { value: 30, mode: 'total' }, [12, 12, 10])], T0);
    expect(st2.working).toEqual({ value: 30, mode: 'total' });
    expect(st2.flag).toBe(null);
  });
});

describe('seed', () => {
  it('seated machine shoulder press starts at 55/55 🔵 Attempting, last owned 50/50', () => {
    const seed = buildSeed(T0, 0);
    const ex = seed.exercises.find((e) => e.id === 'seated-shoulder-press')!;
    const logs = seed.logs.filter((l) => l.exerciseId === ex.id);
    const st = computeFlagState({ load: ex.start, date: T0 }, logs, T0);
    expect(st.flag).toBe('attempting');
    expect(formatLoad(st.working)).toBe('55/55');
    expect(formatLoad(st.owned)).toBe('50/50');
  });

  it('every other seeded lift starts with no flag at its listed weight', () => {
    const seed = buildSeed(T0, 0);
    for (const ex of seed.exercises) {
      if (ex.id === 'seated-shoulder-press') continue;
      const st = computeFlagState({ load: ex.start, date: T0 }, [], T0);
      expect(st.flag, ex.name).toBe(null);
      expect(st.working, ex.name).toEqual(ex.start);
    }
  });

  it('every slot points at a real exercise; Day 4 incline press shares Day 1\'s exercise', () => {
    const seed = buildSeed(T0, 0);
    const ids = new Set(seed.exercises.map((e) => e.id));
    for (const d of seed.routine.days) for (const s of d.slots) expect(ids.has(s.exerciseId), s.exerciseId).toBe(true);
    for (const e of seed.exercises) for (const s of e.swapIds) expect(ids.has(s), s).toBe(true);
    const d4 = seed.routine.days.find((d) => d.id === 'day4')!;
    expect(d4.slots.find((s) => s.exerciseId === 'incline-press-machine')?.start).toEqual(ps(35));
  });
});

describe('skeptic review fixes (2026-11-10)', () => {
  it('B1: an extra short set after a full 3/3 still counts as a hit', () => {
    const st = computeFlagState(base50, [log(T0, ps(55), [10, 10, 10, 6], { targetSets: 3 })], T0);
    expect(st.flag).toBe(null);
    expect(st.owned).toEqual(ps(55));
    expect(st.streak).toBe(1);
  });

  it('editing the seeded session: set 3 7→10 → owned, no flag; 7→9 → still Attempting', () => {
    const fixed = computeFlagState(base50, [log(T0, ps(55), [10, 10, 10])], T0);
    expect(fixed.flag).toBe(null);
    expect(fixed.streak).toBe(1);
    expect(computeFlagState(base50, [log(T0, ps(55), [10, 10, 9])], T0).flag).toBe('attempting');
  });

  it('B4: a heavier typo on set 3 does not wipe a session at the working weight', () => {
    const logs = [log(week(0), ps(55), [10, 10, 7]), log(week(1), [ps(55), ps(55), ps(60)], [10, 10, 10])];
    const st = computeFlagState(base50, logs, week(1));
    expect(st.working).toEqual(ps(55));
    expect(st.totals).toHaveLength(2);
  });

  it('B4: a heavier typo on set 3 of a first attempt does not wipe the attempt', () => {
    const st = computeFlagState(base50, [log(T0, [ps(55), ps(55), ps(60)], [10, 10, 7])], T0);
    expect(st.working).toEqual(ps(55));
    expect(st.flag).toBe('attempting');
  });

  it('B4: a lighter warm-up first — dropBackTo and the flag logic agree', () => {
    const base = computeFlagState(base50, [], T0);
    const warm = [
      { load: ps(30), reps: 10, at: 1 },
      { load: ps(55), reps: 7, at: 2 },
    ];
    expect(dropBackTo(base, warm, 10)).toEqual(ps(50));
    const real = log(T0, [ps(30), ps(55), ps(55), ps(55)], [10, 10, 10, 7], { targetSets: 3 });
    const st = computeFlagState(base50, [real], T0);
    expect(st.working).toEqual(ps(55));
    expect(st.flag).toBe('attempting');
  });

  it('3 flat sessions after a first one → Stalled; a long break alone never does', () => {
    const logs = [27, 27, 27, 27].map((_, i) => log(week(i), ps(55), [10, 10, 7]));
    expect(computeFlagState(base50, logs, week(3)).flag).toBe('stalled');
    expect(computeFlagState(base50, logs.slice(0, 1), week(10)).flag).toBe('attempting');
  });

  it('hints say what is needed', () => {
    const att = computeFlagState(base50, [log(T0, ps(55), [10, 10, 7])], T0);
    expect(flagHint(att, 3, 10)).toBe('hit 10,10,10 to own it');
    const own1 = computeFlagState(base50, [log(T0, ps(55), [10, 10, 10])], T0);
    expect(flagHint(own1, 3, 10)).toBe('✓ Own 55/55 · once more → Up it');
    const up = computeFlagState(base50, [log(week(0), ps(50), [10, 10, 10]), log(week(1), ps(50), [10, 10, 10])], week(1));
    expect(flagHint(up, 3, 10)).toBe('try heavier today');
    expect(flagHint(computeFlagState(base50, [], T0), 3, 10)).toBe(null);
  });
});

describe('units (bug 2026-11-16)', () => {
  const tot = (value: number): Load => ({ value, mode: 'total' });
  it('a machine seeded as 105 total but logged as 50/50 adopts 50/50 — no ↓, no drop-back', () => {
    const base105 = { load: tot(105), date: T0 };
    const st = computeFlagState(base105, [log(T0, ps(50), [10, 10, 10, 10])], T0);
    expect(st.working).toEqual(ps(50));
    expect(st.flag).toBe(null);
    expect(st.streak).toBe(1); // that full session counts as the first hit at 50/50
    // A second full 50/50 session in a row → Up it.
    const st2 = computeFlagState(base105, [log(T0, ps(50), [10, 10, 10, 10]), log(week(1), ps(50), [10, 10, 10, 10])], week(1));
    expect(st2.flag).toBe('up');
    // While the working weight is still 105 total, a 50/50 first set never triggers a drop-back.
    expect(dropBackTo(computeFlagState(base105, [], T0), [{ load: ps(50), reps: 6, at: 1 }], 10)).toBe(null);
  });

  it('same number in different units is not the same weight', () => {
    const st = computeFlagState(base50, [log(T0, tot(50), [10, 10, 10])], T0);
    expect(st.working).toEqual(tot(50));
    expect(st.flag).toBe(null);
  });
});

describe('History lift rows (bug 2026-11-17)', () => {
  const tot = (value: number): Load => ({ value, mode: 'total' });
  const ex = (start: Load | null) => ({ id: 'x', name: 'X', mode: start?.mode ?? 'total', start, swapIds: [], createdAt: 0 });

  it('incline cable fly: one full set at 15/15 then dropping to 10/10 is not an attempt', () => {
    const fly = ex(ps(13));
    // An earlier session at 13/13 (as in Riley's history), then 15 once and 10s on another machine.
    const logs = [
      log(week(0), ps(13), [12, 12, 12], { targetSets: 3, targetReps: 12 }),
      log(week(1), [ps(15), ps(10), ps(10)], [12, 12, 12], { targetSets: 3, targetReps: 12 }),
    ];
    const st = computeFlagState({ load: ps(13), date: T0 }, logs, week(1));
    expect(st.working).toEqual(ps(13));
    expect(st.flag).toBe(null);
    const sum = liftSummary(fly, logs, week(1));
    expect(sum.current).toEqual(ps(13));
    expect(sum.change).toBe(0);
    expect(sum.trying).toBe(null);
  });

  it('…and with no earlier session, the 13/13 from notes was never real: 10/10 becomes the start', () => {
    const logs = [log(T0, [ps(15), ps(10), ps(10)], [12, 12, 12], { targetSets: 3, targetReps: 12 })];
    const st = computeFlagState({ load: ps(13), date: T0 }, logs, T0);
    expect(st.working).toEqual(ps(10));
    expect(st.flag).toBe(null);
  });

  it('an attempted weight shows as "trying", not as the current weight', () => {
    const logs = [log(T0, ps(55), [10, 10, 7])];
    const sum = liftSummary(ex(ps(50)), logs, T0);
    expect(sum.current).toEqual(ps(50));
    expect(sum.trying).toEqual(ps(55));
    expect(sum.change).toBe(0);
  });

  it('flat press machine: seeded 105 total, logged 50/50 → start 50/50, no −55', () => {
    const logs = [log(T0, ps(50), [10, 10, 10, 10]), log(week(1), ps(50), [10, 10, 10, 10])];
    const sum = liftSummary(ex(tot(105)), logs, week(1));
    expect(sum.start).toEqual(ps(50));
    expect(sum.current).toEqual(ps(50));
    expect(sum.change).toBe(0);
  });
});

describe('starting weight from notes is a guess (bug 2026-11-18)', () => {
  const tot = (value: number): Load => ({ value, mode: 'total' });
  it('hip thrust: notes said 85, first session at 50 → 50 is the start, no lighter-day', () => {
    const base = { load: tot(85), date: T0 };
    const before = computeFlagState(base, [], T0);
    expect(before.verified).toBe(false);
    const one = computeFlagState(base, [log(T0, tot(50), [12, 12, 12], { targetReps: 12 })], T0);
    expect(one.working).toEqual(tot(50));
    expect(one.verified).toBe(true);
    expect(one.streak).toBe(1);
    const two = computeFlagState(base, [log(T0, tot(50), [12, 12, 12], { targetReps: 12 }), log(week(1), tot(50), [12, 12, 12], { targetReps: 12 })], week(1));
    expect(two.flag).toBe('up');
  });

  it('once a weight is logged, a lighter session is still a lighter day (unchanged)', () => {
    const logs = [log(week(0), ps(50), [10, 10, 10]), log(week(1), ps(40), [10, 10, 10])];
    expect(computeFlagState(base50, logs, week(1)).working).toEqual(ps(50));
  });
});


describe('progress is weight, not reps (bug 2026-12-07)', () => {
  it('hitting target never builds toward Stalled, even mixed with misses', () => {
    const logs = [
      log(week(0), ps(55), [10, 10, 7]), // attempt (miss)
      log(week(1), ps(55), [10, 10, 10]), // hit → own it
      log(week(2), ps(55), [10, 10, 9]), // miss
      log(week(3), ps(55), [10, 10, 10]), // hit
      log(week(4), ps(55), [10, 10, 8]), // miss
    ];
    expect(computeFlagState(base50, logs, week(4)).flag).toBe(null); // old rule said Stalled
  });

  it('4 misses in a row with no improvement is still Stalled', () => {
    const logs = [27, 27, 27, 27].map((_, i) => log(week(i), ps(55), [10, 10, 7]));
    expect(computeFlagState(base50, logs, week(3)).flag).toBe('stalled');
  });

  it('a hit after a stall clears it', () => {
    const logs = [...[0, 1, 2, 3].map((i) => log(week(i), ps(55), [10, 10, 7])), log(week(4), ps(55), [10, 10, 10])];
    expect(computeFlagState(base50, logs, week(4)).flag).toBe(null);
  });

  it('moving up mid-session (50, then 55 × 3 full) counts as owning 55', () => {
    const st = computeFlagState(base50, [log(T0, [ps(50), ps(55), ps(55), ps(55)], [10, 10, 10, 10], { targetSets: 3 })], T0);
    expect(st.working).toEqual(ps(55));
    expect(st.owned).toEqual(ps(55));
    expect(st.streak).toBe(1);
  });

  it('one stray heavier set mid-session still does not count', () => {
    const st = computeFlagState(base50, [log(T0, [ps(50), ps(60), ps(50)], [10, 10, 10])], T0);
    expect(st.working).toEqual(ps(50));
  });
});
