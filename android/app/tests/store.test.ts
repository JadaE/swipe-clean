// Debounced saves (JC-413 item 2): fewer whole-state writes while swiping, nothing lost on flush / background.
import assert from 'node:assert/strict';
import { createStore, Saved } from '../src/store';
import { DEFAULT_SETTINGS } from '../src/settings';
let n = 0; const tests: [string, () => Promise<void>][] = []; const t = (name: string, f: () => Promise<void>) => tests.push([name, f]);
const st = (k: number): Saved => ({ decisions: { ['i' + k]: 'keep' }, history: [], front: [], days: {}, removed: {}, settings: { ...DEFAULT_SETTINGS }, storageLog: [] });
function fakeKV(fail = 0) {
  const writes: string[] = []; let data: string | null = null; let fails = fail;
  return { writes, get data() { return data; },
    async getItem() { return data; },
    async setItem(_k: string, v: string) { if (fails > 0) { fails--; throw new Error('disk'); } writes.push(v); data = v; },
    async removeItem() { data = null; } };
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

t('a single change is not written immediately, but is written after the idle delay', async () => {
  const kv = fakeKV(); const s = createStore(kv, 30, 60);
  s.save(st(1)); assert.equal(kv.writes.length, 0);
  await wait(80); assert.equal(kv.writes.length, 1); assert.deepEqual(JSON.parse(kv.writes[0]).decisions, { i1: 'keep' });
});
t('a burst of swipes is compacted into one write of the newest state', async () => {
  const kv = fakeKV(); const s = createStore(kv, 40, 1000);
  for (let k = 1; k <= 10; k++) { s.save(st(k)); await wait(5); }
  await wait(90); assert.equal(kv.writes.length, 1); assert.deepEqual(JSON.parse(kv.writes[0]).decisions, { i10: 'keep' });
});
t('continuous changes still get written by the max-wait ceiling', async () => {
  const kv = fakeKV(); const s = createStore(kv, 1000, 60);
  const iv = setInterval(() => s.save(st(2)), 10); await wait(200); clearInterval(iv);
  assert.ok(kv.writes.length >= 2, 'writes during continuous swiping: ' + kv.writes.length);
  await s.flush();
});
t('flush writes the pending state right away and waits for it', async () => {
  const kv = fakeKV(); const s = createStore(kv, 5000, 5000);
  s.save(st(3)); await s.flush(); assert.equal(kv.writes.length, 1); assert.deepEqual(JSON.parse(kv.data!).decisions, { i3: 'keep' });
  await s.flush(); assert.equal(kv.writes.length, 1); // nothing pending: no extra write
});
t('history is capped at 5,000 steps on disk', async () => {
  const kv = fakeKV(); const s = createStore(kv, 5, 10);
  const x = st(1); x.history = Array.from({ length: 5200 }, (_, i) => ({ id: 'i' + i, prev: null, next: 'keep' as const }));
  s.save(x); await s.flush(); assert.equal(JSON.parse(kv.data!).history.length, 5000); assert.equal(JSON.parse(kv.data!).history[0].id, 'i200');
});
t('clearAll drops a pending debounced save so cleared data does not come back', async () => {
  const kv = fakeKV(); const s = createStore(kv, 30, 60);
  s.save(st(4)); await s.clearAll(); await wait(100); assert.equal(kv.data, null); assert.equal(kv.writes.length, 0);
});
t('a failed write is retried', async () => {
  const kv = fakeKV(1); const s = createStore(kv, 5, 10);
  s.save(st(5)); await wait(600); await s.flush(); assert.equal(kv.writes.length, 1); assert.deepEqual(JSON.parse(kv.data!).decisions, { i5: 'keep' });
});
t('saves after a flush start a new debounce window', async () => {
  const kv = fakeKV(); const s = createStore(kv, 20, 40);
  s.save(st(6)); await s.flush(); s.save(st(7)); assert.equal(kv.writes.length, 1); await wait(70); assert.equal(kv.writes.length, 2);
});

(async () => { for (const [name, f] of tests) { await f(); n++; console.log('PASS', name); } console.log(n + ' passed'); })().catch(e => { console.error(e); process.exit(1); });
