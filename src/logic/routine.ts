// Starting a workout and the "Just today" / "Permanently" modify flow. Pure functions:
// each returns new objects; the caller saves them.

import type { DayKey, Routine, Slot, Workout } from '../data/types';

export type Scope = 'today' | 'permanent';

export type SlotChange =
  | { kind: 'swap'; exerciseId: string; sets?: number; reps?: number }
  | { kind: 'setsReps'; sets: number; reps: number }
  | { kind: 'remove' };

export function startWorkout(routine: Routine, dayId: string, date: DayKey, id: string, now: number): Workout {
  const day = routine.days.find((d) => d.id === dayId);
  if (!day) throw new Error(`No routine day ${dayId}`);
  return { id, date, dayId, plan: day.slots.map((s) => ({ ...s })), startedAt: now };
}

function applyChange(slots: Slot[], slotId: string, c: SlotChange): Slot[] {
  if (c.kind === 'remove') return slots.filter((s) => s.id !== slotId);
  return slots.map((s) => {
    if (s.id !== slotId) return s;
    if (c.kind === 'setsReps') return { ...s, sets: c.sets, reps: c.reps };
    // A swapped-in exercise has its own history and starting weight, so drop the per-day start.
    return { ...s, exerciseId: c.exerciseId, sets: c.sets ?? s.sets, reps: c.reps ?? s.reps, start: undefined };
  });
}

/**
 * "Just today" changes only this workout's plan; the routine is untouched, so the original
 * is back next session. "Permanently" changes both.
 */
export function modifySlot(
  routine: Routine,
  workout: Workout,
  slotId: string,
  change: SlotChange,
  scope: Scope,
): { routine: Routine; workout: Workout } {
  const w = { ...workout, plan: applyChange(workout.plan, slotId, change) };
  if (scope === 'today') return { routine, workout: w };
  const r: Routine = {
    ...routine,
    days: routine.days.map((d) => (d.id === workout.dayId ? { ...d, slots: applyChange(d.slots, slotId, change) } : d)),
  };
  return { routine: r, workout: w };
}

// ---------- editing the list of days (Settings → Routine) ----------
// Lift days are named "Day N — Label"; N always follows the order on Home, so moving or
// removing a day renumbers the rest. Day ids never change, so history stays attached.

/** "Day 1 — Push" → "Push". A name without the "Day N —" prefix is returned as is. */
export function dayLabel(name: string): string {
  return name.replace(/^Day\s*\d+\s*[—–-]\s*/, '').trim() || name;
}

function renumber(r: Routine): Routine {
  let n = 0;
  return { ...r, days: r.days.map((d) => (d.kind === 'lift' ? { ...d, name: `Day ${++n} — ${dayLabel(d.name)}` } : d)) };
}

/** Moves a lift day one place earlier (-1) or later (+1) among the lift days. */
export function moveDay(r: Routine, dayId: string, by: -1 | 1): Routine {
  const lifts = r.days.filter((d) => d.kind === 'lift');
  const i = lifts.findIndex((d) => d.id === dayId);
  const j = i + by;
  if (i < 0 || j < 0 || j >= lifts.length) return r;
  [lifts[i], lifts[j]] = [lifts[j], lifts[i]];
  let k = 0;
  return renumber({ ...r, days: r.days.map((d) => (d.kind === 'lift' ? lifts[k++] : d)) });
}

export function renameDay(r: Routine, dayId: string, label: string): Routine {
  const l = label.trim();
  if (!l) return r;
  return renumber({ ...r, days: r.days.map((d) => (d.id === dayId ? { ...d, name: l } : d)) });
}

/** Removes a lift day from the routine (its past workouts and logs stay in History). Keeps at least one lift day. */
export function removeDay(r: Routine, dayId: string): Routine {
  const lifts = r.days.filter((d) => d.kind === 'lift');
  if (lifts.length <= 1 || !lifts.some((d) => d.id === dayId)) return r;
  return renumber({ ...r, days: r.days.filter((d) => d.id !== dayId) });
}

/** Adds an empty lift day after the last lift day. */
export function addDay(r: Routine, id: string, label: string): Routine {
  const day = { id, name: label.trim() || 'New day', kind: 'lift' as const, slots: [] };
  let last = -1;
  r.days.forEach((d, i) => d.kind === 'lift' && (last = i));
  const days = [...r.days];
  days.splice(last + 1, 0, day);
  return renumber({ ...r, days });
}
