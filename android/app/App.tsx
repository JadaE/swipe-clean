// Swipe Clean v0.01: sort your phone's photos and videos yourself, one swipe at a time.
// The app never decides, suggests or pre-selects anything. Removal only happens through Android's own confirmation dialog.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, useColorScheme, Modal, FlatList, useWindowDimensions, AppState, Vibration, Linking, Alert, BackHandler, ActivityIndicator, Switch } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { C, G, onTheme, applyTheme, resolveTheme, themeName } from './src/theme';
import { Ring, Btn, Card, T, Thumb, Bar } from './src/ui';
import * as L from './src/logic';
import { native, checkAccess, requestAccess, Access, shareItem } from './src/media';
import * as Store from './src/store';
import * as Stats from './src/stats';
import * as Cal from './src/calendar';
import * as Trash from './src/trash';
import { fetchLatest, isNewer, openDownload, UpdateInfo } from './src/update';
import { setReminder } from './src/reminder';
import { VERSION_NAME } from './src/version';
import { Mascot } from './src/Mascot';
import * as Transfer from './src/transfer';
import { UPDATE_SOURCE_LABEL, UPDATE_CHECK_SHORT, UPDATE_CHECK_LONG } from './src/channel';
import { mascotBus } from './src/mascot';
import { Welcome, AccessScreen } from './src/screens/common';
import type { Screen } from './src/screens/common';
import { Home, HomeUi } from './src/screens/Home';
import { SwipeScreen } from './src/screens/Swipe';
import { MonthsScreen, CompareScreen, CalendarScreen } from './src/screens/Browse';
import { StatsScreen, PileScreen, RemovedScreen } from './src/screens/Library';
import { SettingsScreen, TransferScreen, About, stamp } from './src/screens/Settings';
import { st } from './src/screens/styles';

const BATCH = 250;

export default function App() {
  return <SafeAreaProvider><Main /></SafeAreaProvider>;
}

function Main() {
  const [saved, setSaved] = useState<Store.Saved | null>(null);
  const [items, setItems] = useState<L.Media[] | null>(null);
  const [access, setAccess] = useState<Access>('denied');
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [storage, setStorage] = useState<{ total: number; free: number } | null>(null);
  const [trash, setTrash] = useState<{ supported: boolean; bytes: number; count: number } | null>(null);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [untracked, setUntracked] = useState(0); // Pile items gone from the phone with no record (size unknown)
  const toastT = useRef<any>(null);
  const savedRef = useRef<Store.Saved | null>(null); savedRef.current = saved;
  const accessRef = useRef<Access>('denied'); accessRef.current = access;
  const trashChecking = useRef(false);
  const say = (m: string, ms = 2600) => { setToast(m); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(null), ms); };

  const commit = useCallback((f: (s: Store.Saved) => Store.Saved) => setSaved(prev => { if (!prev) return prev; const n = f(prev); if (n === prev) return prev; Store.save(n); return n; }), []);

  const refreshDevice = useCallback(async () => {
    if (!native) return;
    try { setStorage(await native.storage()); } catch {}
    try { setTrash(await native.trashInfo()); } catch {}
  }, []);
  const loadMedia = useCallback(async () => {
    if (!native) { setItems([]); return; }
    setLoading(true);
    try { setItems(await native.queryAll()); } catch (e: any) { say('Couldn’t read your photos: ' + (e?.message || e)); setItems([]); }
    setLoading(false); refreshDevice();
  }, [refreshDevice]);

  // Trash check (v0.0.7): looks up, READ-ONLY, every item Swipe Clean moved to the trash that isn't freed or put back
  // yet, plus Pile items that v0.0.6 trashed without recording. Runs on open, on return to the app and on Stats.
  // Never removes, restores or changes anything on the phone; it only updates Swipe Clean's own records.
  const checkTrash = useCallback(async () => {
    const s0 = savedRef.current; if (!native || !native.canTrash || !native.mediaStatus || !s0 || trashChecking.current) return;
    const full = accessRef.current === 'full';
    const orphans = Trash.pileWithoutRecord(s0.decisions, s0.removed);
    const uris = [...new Set([...Object.values(s0.removed).filter(Trash.needsCheck).map(r => r.uri), ...orphans.map(id => Trash.uriForId(id)!)])];
    if (!uris.length) { setUntracked(0); return; }
    trashChecking.current = true;
    try {
      const st = await native.mediaStatus(uris); const now = Date.now();
      const found = Trash.recover(orphans, st, now); setUntracked(Trash.goneWithoutRecord(orphans, st, full).length);
      let reload = false;
      commit(x => {
        const r = Trash.reconcile(x.removed, st, now, full); const removed = { ...r.removed }; let decisions = x.decisions; let changed = r.changed;
        if (r.restored.length) { decisions = { ...decisions }; for (const id of r.restored) delete decisions[id]; reload = true; } // put back elsewhere: undecided again, like an in-app put-back
        for (const f of found) if (!removed[f.id] || removed[f.id].restored) { removed[f.id] = { ...f, filename: f.filename ?? null }; changed = true; }
        return changed ? { ...x, removed, decisions } : x;
      });
      if (reload) loadMedia();
    } catch {} finally { trashChecking.current = false; }
  }, [commit, loadMedia]);

  // boot
  useEffect(() => { (async () => {
    const s = await Store.load(); setSaved(s);
    const a = await checkAccess().catch(() => 'denied' as Access); setAccess(a);
    if (!s.settings.seenWelcome) setScreen({ name: 'welcome' }); else if (a === 'denied') setScreen({ name: 'access' }); else { setScreen({ name: 'home' }); loadMedia(); }
    // update check: at most once a day, version file only
    if (Date.now() - s.settings.lastUpdateCheck > L.DAY) fetchLatest().then(u => { if (isNewer(u)) setUpdate(u); }).catch(() => {}).finally(() => commit(x => ({ ...x, settings: { ...x.settings, lastUpdateCheck: Date.now() } })));
  })(); }, []);
  useEffect(() => { const sub = AppState.addEventListener('change', st => { if (st === 'background' || st === 'inactive') Store.flush(); if (st === 'active') { refreshDevice(); checkTrash(); } }); return () => sub.remove(); }, [refreshDevice, checkTrash]);
  useEffect(() => { if (saved && access !== 'denied') checkTrash(); }, [!!saved, access]);
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (screen.name !== 'home' && screen.name !== 'welcome' && screen.name !== 'access') { setScreen({ name: 'home' }); return true; } return false; }); return () => sub.remove(); }, [screen]);

  useEffect(() => { if (!storage || !saved || saved.storageLog.some(x => x.tag === 'baseline')) return;
    commit(s => ({ ...s, statsSince: s.statsSince || Date.now(), storageLog: [{ at: Date.now(), used: storage.total - storage.free, total: storage.total, tag: 'baseline' as const }, ...s.storageLog] })); }, [storage, !!saved]);
  const removedIds = useMemo(() => new Set(Object.values(saved?.removed || {}).filter(r => !r.restored).map(r => r.id)), [saved?.removed]);
  const live = useMemo(() => (items || []).filter(m => !removedIds.has(m.id)), [items, removedIds]);
  const byId = useMemo(() => new Map(live.map(m => [m.id, m])), [live]);
  // Decks are built lazily: only once "More ways to sort" is opened (they're not shown before that), and kept while
  // moving between screens. When items only leave the library (trash / delete), their ids are dropped from the cached
  // decks instead of rebuilding and re-sorting everything; any reload rebuilds.
  // Home's UI-only choices (On-this-day date, "More ways to sort" open) are remembered here across screen changes, as before.
  const homeUi = useRef<HomeUi>({ otdOffset: 0, otdWeek: false, moreOpen: false });
  const deckCache = useRef<{ decks: L.Deck[]; byId: Map<string, L.Media> } | null>(null);
  const getDecks = useCallback(() => {
    const c = deckCache.current;
    if (c && c.byId === byId) return c.decks;
    const decks = c && L.onlyRemovals(c.byId, live) ? L.removeFromDecks(c.decks, live) : L.buildDecks(live);
    deckCache.current = { decks, byId }; return decks;
  }, [byId, live]);

  // Appearance: Dark (default) / Light / Match my phone. Applied before anything below renders.
  const phone = useColorScheme();
  const insets = useSafeAreaInsets(); // the top bar draws its surface under the status bar and pads by insets.top itself
  applyTheme(resolveTheme(saved?.settings.theme, phone));
  if (!saved) return <View style={st.fill} />;
  const S = saved;
  const today = S.days[L.dayKey(Date.now())] || { date: '', activeMs: 0, decided: 0, trashedBytes: 0, deletedBytes: 0 };
  const pile = live.filter(m => S.decisions[m.id] === 'remove');
  const pileBytes = pile.reduce((a, m) => a + m.size, 0);
  const sortedCount = live.filter(m => S.decisions[m.id]).length;
  const tsum = Stats.trashSummary(S.removed, Date.now());
  // trash = still in Android's trash (checked); delete = fully freed (deleted, or emptied from the trash)
  const totals = { trash: tsum.bytes, delete: Object.values(S.removed).filter(r => !r.restored).reduce((a, r) => a + r.bytes, 0) - tsum.bytes, label: Stats.emptiesLabel(tsum) };

  const decide = (id: string, d: L.Decision, from?: 'compare') => {
    mascotBus.react(from === 'compare' ? 'compare' : d);   // Lil reacts the same happy way to every choice
    commit(s => { const r = L.applyDecision(s.decisions, s.history, id, d); const days = L.logDecision(s.days);
      const before = s.days[L.dayKey(Date.now())]?.activeMs || 0, after = days[L.dayKey(Date.now())].activeMs, goal = Cal.goalMs(s.settings.goalMin);
      if (before < goal && after >= goal) setTimeout(() => say(`${s.settings.goalMin} minutes today. That’s your daily goal.`, 3500), 0);
      return { ...s, ...r, decidedAt: stamp(s.decidedAt, id, d), days, front: s.front.filter(x => x !== id) }; });
    try { Vibration.vibrate(d === 'remove' ? 10 : 5); } catch {}
  };
  const undo = () => {
    const r = L.undoLast(S.decisions, S.history); if (!r) { say('Nothing to undo'); return; }
    mascotBus.react('undo');
    commit(s => ({ ...s, decisions: r.decisions, history: r.history, decidedAt: stamp(s.decidedAt, r.entry.id, r.entry.prev), front: r.entry.prev ? s.front : [r.entry.id, ...s.front.filter(x => x !== r.entry.id)] }));
    const m = byId.get(r.entry.id); say('Undone' + (m?.filename ? ': ' + m.filename : ''));
  };

  const body = (() => {
    switch (screen.name) {
      case 'welcome': return <Welcome onDone={async () => { commit(s => ({ ...s, settings: { ...s.settings, seenWelcome: true } })); const a = await checkAccess(); setAccess(a); if (a === 'denied') setScreen({ name: 'access' }); else { setScreen({ name: 'home' }); loadMedia(); } }} />;
      case 'access': return <AccessScreen onAsk={async () => { const a = await requestAccess(); setAccess(a); if (a !== 'denied') { setScreen({ name: 'home' }); loadMedia(); } else say('No access yet. You can allow it in Settings → Apps → Swipe Clean → Permissions.', 4500); }} />;
      case 'swipe': return <SwipeScreen deck={screen.deck} S={S} onSound={on => commit(x => ({ ...x, settings: { ...x.settings, soundOn: on } }))} byId={byId} today={today} onDecide={decide} onUndo={undo} onBack={() => setScreen({ name: 'home' })} onPile={() => setScreen({ name: 'pile' })} pileCount={pile.length} />;
      case 'pile': return <PileScreen pile={pile} bytes={pileBytes} S={S} onBack={() => setScreen({ name: 'home' })} onUndo={undo}
        onKeep={id => { commit(s => ({ ...s, ...L.applyDecision(s.decisions, s.history, id, 'keep'), decidedAt: stamp(s.decidedAt, id, 'keep') })); say('Moved back to Keep (undo is available)'); }}
        onRemoved={(list, mode, st) => { commit(s => { const removed = { ...s.removed }; let days = s.days; let bytes = 0; const now = Date.now(); const by = new Map(st.map(x => [x.uri, x]));
          for (const m of list) { const x = by.get(m.uri);
            removed[m.id] = { id: m.id, uri: m.uri, filename: m.filename, bytes: m.size, at: now, mode, kind: m.type === 'VIDEO' ? 'video' : 'photo',
              ...(mode === 'trash' && x?.state === 'trashed' ? { checkedAt: now, ...(x.expiresAt ? { expiresAt: x.expiresAt } : {}) } : {}),
              ...(mode === 'trash' && x?.state === 'gone' ? { freedAt: now } : {}) }; bytes += m.size; }
          days = L.logRemoval(days, bytes, mode); return { ...s, removed, days }; }); refreshDevice(); }}
        onSnaps={snaps => commit(s => ({ ...s, storageLog: s.storageLog.concat(snaps).slice(-400) }))} />;
      case 'removed': return <RemovedScreen S={S} onBack={() => setScreen({ name: 'home' })} onRestored={ids => { commit(s => { const removed = { ...s.removed }; const decisions = { ...s.decisions };
          for (const id of ids) { removed[id] = { ...removed[id], restored: true }; delete decisions[id]; } return { ...s, removed, decisions }; }); loadMedia(); }} />;
      case 'settings': return <SettingsScreen S={S} onTransfer={() => setScreen({ name: 'transfer' })} update={update} setUpdate={setUpdate} onBack={() => setScreen({ name: 'home' })} commit={commit} say={say}
        onClear={async () => { await Store.clearAll(); const s = await Store.load(); setSaved({ ...s, settings: { ...s.settings, seenWelcome: true } }); setScreen({ name: 'home' }); say('Cleared. Nothing is saved on this phone now.'); }} />;
      case 'transfer': return <TransferScreen S={S} commit={commit} say={say} onBack={() => setScreen({ name: 'settings' })} />;
      case 'about': return <About S={S} onBack={() => setScreen({ name: 'home' })} />;
      case 'stats': return <StatsScreen S={S} storage={storage} say={say} untracked={untracked} onOpen={checkTrash} onBack={() => setScreen({ name: 'home' })} />;
      case 'calendar': return <CalendarScreen S={S} onBack={() => setScreen({ name: 'home' })} />;
      case 'months': return <MonthsScreen live={live} S={S} commit={commit} go={setScreen} onBack={() => setScreen({ name: 'home' })} />;
      case 'compare': return <CompareScreen live={live} S={S} onDecide={(id, d) => decide(id, d, 'compare')} onUndo={undo} onBack={() => setScreen({ name: 'home' })} />;
      default: return <Home getDecks={getDecks} ui={homeUi.current} S={S} live={live} byId={byId} today={today} storage={storage} trash={trash} totals={totals} pile={pile} pileBytes={pileBytes} sortedCount={sortedCount}
        access={access} loading={loading || items === null} update={update} go={setScreen}
        onMoreAccess={async () => { const a = await requestAccess(); setAccess(a); loadMedia(); }} />;
    }
  })();
  return (
    <SafeAreaView style={st.fill} edges={['bottom']} onTouchStart={() => mascotBus.poke()}>
      <StatusBar style={themeName() === 'light' ? 'dark' : 'light'} />
      {screen.name === 'welcome' || screen.name === 'access' ? <View style={{ flex: 1, paddingTop: insets.top }}>{body}</View> : body}
      {toast ? <View style={st.toast} pointerEvents="none"><Text style={{ color: C.ink, fontSize: 14 }}>{toast}</Text></View> : null}
    </SafeAreaView>
  );
}

