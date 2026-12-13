import assert from 'node:assert/strict';
import * as Cal from '../src/calendar';
import * as S from '../src/stats';
import * as L from '../src/logic';
import * as Th from '../src/theme';
let n = 0; const t = (name: string, f: () => void) => { f(); n++; console.log('PASS', name); };
const at = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime(); // LOCAL time
const day = (date: string, minutes: number, decided = 10): L.DayLog => ({ date, activeMs: minutes * 60000, decided, trashedBytes: 0, deletedBytes: 0 });
const now = at(2026, 12, 7, 21);

t('goal day: active time reaches the goal (same test as the in-app goal message); one second short is not a goal day', () => {
  assert.equal(Cal.goalReached(day('d', 15), 15), true); assert.equal(Cal.goalReached(day('d', 20), 15), true);
  assert.equal(Cal.goalReached({ ...day('d', 15), activeMs: 15 * 60000 - 1000 }, 15), false);
  assert.equal(Cal.goalReached(undefined, 15), false);
});
t('goalMs: the shared goal threshold is goalMin minutes in milliseconds', () => {
  assert.equal(Cal.goalMs(15), 15 * 60000); assert.equal(Cal.goalMs(0), 0);
  assert.equal(Cal.goalReached({ ...day('d', 0), activeMs: Cal.goalMs(15) }, 15), true);
  assert.equal(Cal.goalReached({ ...day('d', 0), activeMs: Cal.goalMs(15) - 1 }, 15), false);
});
t('a goal of 0 or less never marks a day', () => { assert.equal(Cal.goalReached(day('d', 5), 0), false); assert.equal(Cal.dayState(day('d', 5), 0), 'some'); });
t('day states: goal / some sorting / none', () => {
  assert.equal(Cal.dayState(day('d', 16), 15), 'goal'); assert.equal(Cal.dayState(day('d', 3, 12), 15), 'some');
  assert.equal(Cal.dayState({ ...day('d', 0, 1) }, 15), 'some'); assert.equal(Cal.dayState(day('d', 0, 0), 15), 'none'); assert.equal(Cal.dayState(undefined, 15), 'none');
});
t('the goal setting is read live: the same day changes state with a different goal', () => {
  const d = day('d', 10); assert.equal(Cal.dayState(d, 10), 'goal'); assert.equal(Cal.dayState(d, 15), 'some');
});
t('month grid: Monday first, right leading blanks and length (Dec 2026 starts Tue, 31 days)', () => {
  const g = Cal.monthGrid({ y: 2026, m: 11 }); assert.deepEqual(g[0].slice(0, 3), [null, '2026-12-01', '2026-12-02']);
  const flat = g.flat().filter(Boolean); assert.equal(flat.length, 31); assert.equal(flat[30], '2026-12-31'); assert.ok(g.every(r => r.length === 7));
});
t('month grid: leap February, a month starting Monday, a month starting Sunday', () => {
  assert.equal(Cal.monthGrid({ y: 2028, m: 1 }).flat().filter(Boolean).length, 29); assert.equal(Cal.monthGrid({ y: 2027, m: 1 }).flat().filter(Boolean).length, 28);
  assert.equal(Cal.monthGrid({ y: 2026, m: 5 })[0][0], '2026-06-01'); // Mon 1 Jun 2026
  const feb = Cal.monthGrid({ y: 2026, m: 1 }); assert.equal(feb[0][6], '2026-02-01'); assert.equal(feb[0].filter(Boolean).length, 1); // Sun 1 Feb 2026
});
t('month grid across a DST change keeps every date once, in order', () => {
  for (const ym of [{ y: 2026, m: 2 }, { y: 2026, m: 9 }, { y: 2026, m: 10 }]) {
    const f = Cal.monthGrid(ym).flat().filter(Boolean) as string[]; assert.equal(new Set(f).size, f.length); assert.deepEqual([...f].sort(), f);
    f.forEach((k, i) => assert.equal(k, Cal.cellKey(ym, i + 1)));
  }
});
t('grid keys match the app day keys (local day), also near midnight', () => {
  assert.equal(Cal.cellKey({ y: 2026, m: 9 }, 5), L.dayKey(at(2026, 10, 5, 0, 1))); assert.equal(Cal.cellKey({ y: 2026, m: 9 }, 5), L.dayKey(at(2026, 10, 5, 23, 59)));
});
t('shiftMonth wraps years both ways', () => {
  assert.deepEqual(Cal.shiftMonth({ y: 2026, m: 11 }, 1), { y: 2027, m: 0 }); assert.deepEqual(Cal.shiftMonth({ y: 2026, m: 0 }, -1), { y: 2025, m: 11 });
  assert.deepEqual(Cal.shiftMonth({ y: 2026, m: 5 }, -18), { y: 2024, m: 11 }); assert.deepEqual(Cal.ymOf(now), { y: 2026, m: 11 });
});
t('month title', () => { assert.equal(Cal.monthTitle({ y: 2026, m: 11 }), 'December 2026'); });
t('month summary counts goal days and other sorting days for that month only', () => {
  const days = { '2026-12-01': day('2026-12-01', 15), '2026-12-02': day('2026-12-02', 4), '2026-12-03': day('2026-12-03', 30), '2026-11-30': day('2026-11-30', 40), '2027-01-01': day('2027-01-01', 40) };
  assert.deepEqual(Cal.monthSummary({ y: 2026, m: 11 }, days, 15), { goalDays: 2, someDays: 1 });
  assert.deepEqual(Cal.monthSummary({ y: 2026, m: 10 }, days, 15), { goalDays: 1, someDays: 0 });
  assert.deepEqual(Cal.monthSummary({ y: 2026, m: 9 }, {}, 15), { goalDays: 0, someDays: 0 });
});
t('earliest month: first saved day, never after the current month; empty data stays on the current month', () => {
  assert.deepEqual(Cal.earliestMonth({}, {}, now), { y: 2026, m: 11 });
  const days = { '2026-09-14': day('2026-09-14', 1) }; assert.deepEqual(Cal.earliestMonth(days, {}, now), { y: 2026, m: 8 });
  const log = S.daily([{ id: 'a', uri: 'content://media/external/images/media/1', bytes: 5, at: at(2026, 7, 3), mode: 'trash' }], {}, now); assert.deepEqual(Cal.earliestMonth(days, log, now), { y: 2026, m: 6 });
  assert.deepEqual(Cal.earliestMonth({ '2030-01-01': day('2030-01-01', 1) }, {}, now), { y: 2026, m: 11 });
  assert.deepEqual(Cal.earliestMonth({ junk: day('junk', 1) }, {}, now), { y: 2026, m: 11 });
});
t('day detail: bytes are only what the app recorded as removed (restored items excluded); nothing is invented', () => {
  const rec = (o: Partial<S.RemovalRec>): S.RemovalRec => ({ id: 'r' + Math.random(), uri: 'content://media/external/images/media/1', bytes: 1000, at: at(2026, 12, 5), mode: 'trash', ...o });
  const days = { '2026-12-05': day('2026-12-05', 16, 80), '2026-12-06': day('2026-12-06', 2, 9) };
  const log = S.daily([rec({ bytes: 3e6 }), rec({ bytes: 5e6, kind: 'video' }), rec({ bytes: 9e9, restored: true })], days, now);
  const a = Cal.dayDetail('2026-12-05', days, log, 15); assert.equal(a.state, 'goal'); assert.equal(a.removedBytes, 8e6); assert.equal(a.photos, 1); assert.equal(a.videos, 1); assert.equal(a.hasRemoval, true); assert.equal(a.minutes, 16); assert.equal(a.sorted, 80);
  const b = Cal.dayDetail('2026-12-06', days, log, 15); assert.equal(b.state, 'some'); assert.equal(b.removedBytes, 0); assert.equal(b.hasRemoval, false);
  const c = Cal.dayDetail('2026-12-04', days, log, 15); assert.equal(c.state, 'none'); assert.equal(c.removedBytes, 0); assert.equal(c.hasRemoval, false); assert.equal(c.minutes, 0);
});
t('a removal on a day with no sorting still shows its bytes but the day is not a goal day', () => {
  const log = S.daily([{ id: 'a', uri: 'content://media/external/images/media/1', bytes: 7e6, at: at(2026, 12, 2), mode: 'delete' }], {}, now);
  const d = Cal.dayDetail('2026-12-02', {}, log, 15); assert.equal(d.state, 'none'); assert.equal(d.removedBytes, 7e6); assert.equal(d.hasRemoval, true);
});
t('calendar colours stay readable in both themes (goal-day number on its fill, other numbers on the card)', () => {
  for (const P of [Th.DARK, Th.LIGHT]) { assert.ok(Th.contrast(P.onAcc, P.keep) >= 4.5, 'goal number on fill'); assert.ok(Th.contrast(P.ink, P.card) >= 4.5, 'number on card'); assert.ok(Th.contrast(P.acc, P.card) >= 3, 'ring on card'); assert.ok(Th.contrast(P.keep, P.card) >= 3, 'fill on card'); }
});
console.log(`${n} calendar tests passed`);
