// Calendar of completed days. Pure functions, no React, so they can be unit-tested. Read-only: it only reads what the app
// already saved (the daily log in `days`, and the confirmed-removal totals from Stats.daily). It never writes or invents data.
// "Completed" reuses the app's own daily goal: active sorting time >= Settings goalMin (the same test that shows
// "N minutes today. That's your daily goal."). Days with some sorting but short of the goal are shown separately, not as missed.
import type { DayLog } from './logic';
import type { DayStat } from './stats';

export type DayState = 'goal' | 'some' | 'none';
/** Same rule as the in-app goal toast: active time reached the goal. A goal of 0 or less never counts. */
/** The daily goal in milliseconds. The one place `goalMin * 60000` is written; the goal message, Home ring and calendar all use it. */
export const goalMs = (goalMin: number) => goalMin * 60000;
export const goalReached = (log: DayLog | undefined, goalMin: number) => !!log && goalMin > 0 && (log.activeMs || 0) >= goalMs(goalMin);
export function dayState(log: DayLog | undefined, goalMin: number): DayState {
  if (goalReached(log, goalMin)) return 'goal';
  return log && ((log.decided || 0) > 0 || (log.activeMs || 0) > 0) ? 'some' : 'none';
}

export type YM = { y: number; m: number }; // m: 0-11
export const ymOf = (t: number): YM => { const d = new Date(t); return { y: d.getFullYear(), m: d.getMonth() }; };
export const ymIndex = (a: YM) => a.y * 12 + a.m;
export const shiftMonth = (a: YM, delta: number): YM => { const i = ymIndex(a) + delta; return { y: Math.floor(i / 12), m: ((i % 12) + 12) % 12 }; };
const pad = (n: number) => String(n).padStart(2, '0');
export const cellKey = (a: YM, day: number) => `${a.y}-${pad(a.m + 1)}-${pad(day)}`;
const keyYM = (k: string): YM | null => { const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(k); return m ? { y: +m[1], m: +m[2] - 1 } : null; };
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthTitle = (a: YM) => `${MONTH_NAMES[a.m]} ${a.y}`;
/** Monday-first, like the Stats weeks. */
export const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** Weeks of 7 cells, Monday first. A cell is null (outside the month) or the day's date key. Uses calendar fields, so DST can't shift days. */
export function monthGrid(a: YM): (string | null)[][] {
  const lead = (new Date(a.y, a.m, 1).getDay() + 6) % 7, n = new Date(a.y, a.m + 1, 0).getDate();
  const cells: (string | null)[] = [...Array(lead).fill(null)]; for (let d = 1; d <= n; d++) cells.push(cellKey(a, d));
  while (cells.length % 7) cells.push(null);
  const rows: (string | null)[][] = []; for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7)); return rows;
}

/** Earliest month the calendar can go back to: the first month with any saved day (never later than the current month). */
export function earliestMonth(days: Record<string, DayLog>, log: Record<string, DayStat>, now: number): YM {
  let best = ymOf(now);
  for (const k of [...Object.keys(days), ...Object.keys(log)]) { const y = keyYM(k); if (y && ymIndex(y) < ymIndex(best)) best = y; }
  return best;
}

export type MonthSummary = { goalDays: number; someDays: number };
export function monthSummary(a: YM, days: Record<string, DayLog>, goalMin: number): MonthSummary {
  const o = { goalDays: 0, someDays: 0 };
  for (const row of monthGrid(a)) for (const k of row) { if (!k) continue; const s = dayState(days[k], goalMin); if (s === 'goal') o.goalDays++; else if (s === 'some') o.someDays++; }
  return o;
}

export type DayDetail = { key: string; state: DayState; minutes: number; sorted: number; removedBytes: number; photos: number; videos: number; hasRemoval: boolean };
/** Per-day numbers for the tapped day. removedBytes is the app's own confirmed-removal total for that day (Stats.daily): 0 and hasRemoval=false when none was recorded. */
export function dayDetail(key: string, days: Record<string, DayLog>, log: Record<string, DayStat>, goalMin: number): DayDetail {
  const l = days[key], s = log[key];
  return { key, state: dayState(l, goalMin), minutes: Math.floor((l?.activeMs || 0) / 60000), sorted: l?.decided || 0,
    removedBytes: s?.bytes || 0, photos: s?.photos || 0, videos: s?.videos || 0, hasRemoval: !!s && (s.photos + s.videos) > 0 };
}
