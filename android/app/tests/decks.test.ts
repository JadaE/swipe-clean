// Lazy deck building + incremental removal (JC-413 item 3): dropping removed items from cached decks gives the same
// decks (ids and order) as rebuilding from the remaining library. Decks only sort/group; nothing decides for her.
import assert from 'node:assert/strict';
import * as L from '../src/logic';
let n = 0; const t = (name: string, f: () => void) => { f(); n++; console.log('PASS', name); };

// deterministic pseudo-random library
let seed = 42; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const BUCKETS = ['Camera', 'Screenshots', 'WhatsApp Images', 'Download', 'Telegram', 'Other'];
function lib(count: number): L.Media[] {
  const base = new Date(2024, 0, 1, 10).getTime();
  return Array.from({ length: count }, (_, i) => {
    const video = rnd() < 0.2; const bucket = BUCKETS[Math.floor(rnd() * BUCKETS.length)];
    const takenAt = base + Math.floor(rnd() * 900) * 86400000 + Math.floor(rnd() * 86400000);
    return { id: (video ? 'v' : 'i') + i, uri: 'content://media/external/' + (video ? 'video' : 'images') + '/media/' + i, type: video ? 'VIDEO' : 'PHOTO',
      filename: (bucket === 'Screenshots' ? 'Screenshot_' : video ? 'VID_' : 'IMG_') + i + (video ? '.mp4' : '.jpg'), size: Math.floor(rnd() * 50_000_000) + 1,
      takenAt, addedAt: takenAt, width: 4000, height: 3000, bucket, relPath: bucket === 'Camera' ? 'DCIM/Camera/' : bucket + '/', mime: null, durationMs: video ? 5000 : 0 } as L.Media;
  });
}
// Folders with the same number of items may swap places (tie order follows insertion order on a rebuild); everything else must match exactly.
const strip = (ds: L.Deck[]) => ds.slice().sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(d => ({ id: d.id, ids: d.ids, labels: d.labels, group: d.group, compare: d.compare }));

t('removing items incrementally matches a full rebuild (same decks, ids, order and labels, including regrouped moments / look-alikes)', () => {
  let items = lib(600); let decks = L.buildDecks(items); let prev = new Map(items.map(m => [m.id, m]));
  for (let round = 0; round < 8; round++) {
    const drop = new Set(items.filter(() => rnd() < 0.15).map(m => m.id));
    items = items.filter(m => !drop.has(m.id));
    assert.ok(L.onlyRemovals(prev, items));
    decks = L.removeFromDecks(decks, items);
    const full = L.buildDecks(items);
    assert.deepEqual(strip(decks), strip(full), 'round ' + round);
    const fc = decks.filter(d => d.group === 'folders').map(d => d.ids.length);
    assert.deepEqual(fc, fc.slice().sort((a, b) => b - a), 'folders by remaining count, round ' + round);
    const nf = (x: L.Deck[]) => x.filter(d => d.group !== 'folders').map(d => d.id);
    assert.deepEqual(nf(decks), nf(full), 'non-folder deck order, round ' + round);
    prev = new Map(items.map(m => [m.id, m]));
  }
});
t('no removals: decks are returned as the same objects', () => {
  const items = lib(80); const decks = L.buildDecks(items);
  const out = L.removeFromDecks(decks, items);
  assert.equal(out.length, decks.length); out.forEach((d, i) => assert.equal(d, decks[i]));
});
t('a deck whose items are all gone disappears, like in a rebuild', () => {
  const items = lib(200); const decks = L.buildDecks(items);
  const keep = items.filter(m => m.bucket !== 'Telegram');
  const out = L.removeFromDecks(decks, keep);
  assert.ok(decks.some(d => d.id === 'folder:Telegram')); assert.ok(!out.some(d => d.id === 'folder:Telegram'));
  assert.deepEqual(strip(out), strip(L.buildDecks(keep)));
});
t('folder decks are re-ordered by remaining count', () => {
  const items = lib(400); const decks = L.buildDecks(items);
  const biggest = decks.find(d => d.group === 'folders')!;
  const keep = items.filter(m => !biggest.ids.slice(0, biggest.ids.length - 1).includes(m.id));
  const out = L.removeFromDecks(decks, keep);
  const f = out.filter(d => d.group === 'folders').map(d => d.ids.length);
  assert.deepEqual(f, f.slice().sort((a, b) => b - a));
});
t('removing everything gives no decks', () => { assert.deepEqual(L.removeFromDecks(L.buildDecks(lib(50)), []), []); });
t('onlyRemovals: false with no previous library, when an item is added, or when an item object changed (reload)', () => {
  const items = lib(20); const prev = new Map(items.map(m => [m.id, m]));
  assert.equal(L.onlyRemovals(null, items), false);
  assert.equal(L.onlyRemovals(prev, items.slice(0, 10)), true);
  assert.equal(L.onlyRemovals(prev, items), true);
  assert.equal(L.onlyRemovals(prev, [...items, { ...items[0], id: 'i999' }]), false);
  assert.equal(L.onlyRemovals(prev, items.map((m, i) => i === 3 ? { ...m } : m)), false);
});
t('input decks are not mutated', () => {
  const items = lib(100); const decks = L.buildDecks(items); const before = JSON.stringify(decks);
  L.removeFromDecks(decks, items.slice(0, 50));
  assert.equal(JSON.stringify(decks), before);
});
console.log(n + ' passed');
