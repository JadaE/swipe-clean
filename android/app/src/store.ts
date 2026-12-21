// Local-only persistence (AsyncStorage on this phone). Stores decisions keyed by MediaStore id, never image data.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Decision, HistEntry, DayLog } from './logic';
import type { StorageSnap, RemovalRec } from './stats';
import { Settings, DEFAULT_SETTINGS, migrateSettings } from './settings';
export { DEFAULT_SETTINGS, migrateSettings }; export type { Settings };

// decidedAt (v0.0.9): when each current decision was made, so a data import can tell which choice is newer.
// Same shape as stats.RemovalRec (trash-check fields are optional, so records from older versions load as they are).
export type Removed = RemovalRec & { filename: string | null };
export type Saved = { decisions: Record<string, Decision>; decidedAt?: Record<string, number>; history: HistEntry[]; front: string[]; days: Record<string, DayLog>; removed: Record<string, Removed>; settings: Settings; storageLog: StorageSnap[]; statsSince?: number };
const KEY = 'swipeclean:v1';
export async function load(): Promise<Saved> {
  let s: any = null; try { s = JSON.parse((await AsyncStorage.getItem(KEY)) || 'null'); } catch {}
  return { decisions: s?.decisions || {}, decidedAt: s?.decidedAt || {}, history: s?.history || [], front: s?.front || [], days: s?.days || {}, removed: s?.removed || {}, storageLog: s?.storageLog || [], statsSince: s?.statsSince, settings: migrateSettings(s?.settings) };
}

/**
 * Saves. The whole saved state is still written as one JSON row (same format as before, so old saves load unchanged),
 * but not on every swipe: writes are debounced (SAVE_IDLE_MS after the last change) with a ceiling (SAVE_MAX_WAIT_MS
 * after the first unsaved change), so fast swiping writes at most about once every 2 s instead of once per swipe.
 * Anything unsaved is written by flush(), which runs when the app goes to the background / becomes inactive, and before
 * clearAll(). Writes stay serialised: if one is in flight, the newest state is written right after it.
 * History is capped at 5,000 steps on disk (unlimited while the app is open).
 */
export const SAVE_IDLE_MS = 1000, SAVE_MAX_WAIT_MS = 2000;
type KV = { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void>; removeItem(k: string): Promise<void> };

export function createStore(kv: KV, idleMs = SAVE_IDLE_MS, maxWaitMs = SAVE_MAX_WAIT_MS) {
  let writing: Promise<void> | null = null; let next: Saved | null = null;   // queued for the write loop
  let pending: Saved | null = null;                                          // changed, not yet queued (debounced)
  let idleT: any = null, maxT: any = null;
  async function writeLoop() {
    while (next) { const s = next; next = null;
      try { await kv.setItem(KEY, JSON.stringify({ ...s, history: s.history.slice(-5000) })); } catch (e) { if (!next) next = s; await new Promise(r => setTimeout(r, 500)); } }
    writing = null;
  }
  function clearTimers() { if (idleT) clearTimeout(idleT); if (maxT) clearTimeout(maxT); idleT = maxT = null; }
  /** Move the debounced state into the write queue and start writing. */
  function queue() { clearTimers(); if (!pending) return; next = pending; pending = null; if (!writing) writing = writeLoop(); }
  function save(s: Saved) {
    pending = s;
    if (idleT) clearTimeout(idleT);
    idleT = setTimeout(queue, idleMs);
    if (!maxT) maxT = setTimeout(queue, maxWaitMs);
  }
  /** Write anything unsaved now and wait until the disk write has finished. */
  async function flush() { queue(); if (writing) await writing; }
  async function clearAll() { pending = null; next = null; clearTimers(); if (writing) await writing; await kv.removeItem(KEY); }
  return { save, flush, clearAll };
}
const store = createStore(AsyncStorage as KV);
export const save = store.save;
export const flush = store.flush;
export const clearAll = store.clearAll;
