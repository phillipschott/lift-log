import { describe, expect, it } from 'vitest';
import { buildSeed } from '../data/seed';
import { addDay, dayLabel, modifySlot, moveDay, removeDay, renameDay, startWorkout } from './routine';

const T0 = '2026-11-09';

describe('modify just today / permanently', () => {
  it('#7 just today: swap Squat → Leg press; next session the original is back', () => {
    const { routine } = buildSeed(T0, 0);
    const w1 = startWorkout(routine, 'day3', T0, 'w1', 0);
    const squat = w1.plan.find((s) => s.exerciseId === 'squat')!;
    const r = modifySlot(routine, w1, squat.id, { kind: 'swap', exerciseId: 'leg-press' }, 'today');
    expect(r.workout.plan.find((s) => s.id === squat.id)!.exerciseId).toBe('leg-press');
    expect(r.routine).toBe(routine); // untouched
    const w2 = startWorkout(r.routine, 'day3', '2026-11-16', 'w2', 1);
    expect(w2.plan.find((s) => s.id === squat.id)!.exerciseId).toBe('squat');
  });

  it('#8 permanently: change persists in the routine', () => {
    const { routine } = buildSeed(T0, 0);
    const w1 = startWorkout(routine, 'day1', T0, 'w1', 0);
    const fly = w1.plan.find((s) => s.exerciseId === 'incline-cable-fly')!;
    let r = modifySlot(routine, w1, fly.id, { kind: 'setsReps', sets: 4, reps: 15 }, 'permanent');
    const w2 = startWorkout(r.routine, 'day1', '2026-11-16', 'w2', 1);
    expect(w2.plan.find((s) => s.id === fly.id)).toMatchObject({ sets: 4, reps: 15 });

    r = modifySlot(r.routine, w2, fly.id, { kind: 'remove' }, 'permanent');
    expect(startWorkout(r.routine, 'day1', '2026-11-23', 'w3', 2).plan.some((s) => s.id === fly.id)).toBe(false);
  });

  it('just today remove leaves the routine as it was', () => {
    const { routine } = buildSeed(T0, 0);
    const w = startWorkout(routine, 'day2', T0, 'w', 0);
    const r = modifySlot(routine, w, w.plan[0].id, { kind: 'remove' }, 'today');
    expect(r.workout.plan).toHaveLength(6);
    expect(routine.days.find((d) => d.id === 'day2')!.slots).toHaveLength(7);
  });
});

describe('editing days', () => {
  const r0 = () => buildSeed(T0, 0).routine;
  const names = (r: ReturnType<typeof r0>) => r.days.map((d) => d.name);

  it('drop Day 4 and put Legs first, renumbering, ids kept', () => {
    let r = removeDay(r0(), r0().days.find((d) => d.name.includes('Shape'))!.id);
    const legs = r.days.find((d) => d.name.includes('Legs'))!;
    r = moveDay(moveDay(r, legs.id, -1), legs.id, -1);
    expect(names(r)).toEqual(['Day 1 — Legs', 'Day 2 — Push', 'Day 3 — Pull', 'Boxing']);
    expect(r.days[0].id).toBe(legs.id);
    expect(r.days[0].slots).toEqual(legs.slots);
  });
  it('rename keeps the number; blank is ignored', () => {
    const id = r0().days[0].id;
    expect(renameDay(r0(), id, 'Chest & tris').days[0].name).toBe('Day 1 — Chest & tris');
    expect(renameDay(r0(), id, '  ').days[0].name).toBe('Day 1 — Push');
  });
  it('moves stop at the ends; boxing never moves', () => {
    const r = r0();
    expect(moveDay(r, r.days[0].id, -1)).toBe(r);
    expect(moveDay(r, 'boxing', 1)).toBe(r);
  });
  it('keeps at least one lift day; never removes boxing', () => {
    let r = r0();
    for (const d of r0().days) r = removeDay(r, d.id);
    expect(names(r)).toEqual(['Day 1 — Shape', 'Boxing']);
  });
  it('add goes after the last lift day, before Boxing', () => {
    expect(names(addDay(r0(), 'x', 'Arms'))).toEqual(['Day 1 — Push', 'Day 2 — Pull', 'Day 3 — Legs', 'Day 4 — Shape', 'Day 5 — Arms', 'Boxing']);
  });
  it('dayLabel', () => {
    expect(dayLabel('Day 12 - Pull')).toBe('Pull');
    expect(dayLabel('Arms')).toBe('Arms');
  });
});
