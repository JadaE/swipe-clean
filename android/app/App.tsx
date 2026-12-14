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
import { SwipeCard, CardHandle } from './src/SwipeCard';
import * as L from './src/logic';
import { native, checkAccess, requestAccess, Access, shareItem } from './src/media';
import * as Store from './src/store';
import * as Stats from './src/stats';
import * as Cal from './src/calendar';
import * as Trash from './src/trash';
import { fetchLatest, isNewer, isInstallable, downloadAndInstall, UpdateInfo } from './src/update';
import { MSG as UPDATE_MSG } from './src/installer';
import { setReminder } from './src/reminder';
import { VERSION_NAME } from './src/version';
import { Mascot } from './src/Mascot';
import * as Transfer from './src/transfer';
import { UPDATE_SOURCE_LABEL, UPDATE_CHECK_SHORT, UPDATE_CHECK_LONG } from './src/channel';
import { mascotBus } from './src/mascot';

type Screen = { name: 'welcome' } | { name: 'access' } | { name: 'home' } | { name: 'swipe'; deck: L.Deck } | { name: 'months' } | { name: 'compare' } | { name: 'pile' } | { name: 'removed' } | { name: 'settings' } | { name: 'about' } | { name: 'stats' } | { name: 'calendar' } | { name: 'transfer' };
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
  const [otdOffset, setOtdOffset] = useState(0); const [otdWeek, setOtdWeek] = useState(false); const [moreOpen, setMoreOpen] = useState(false);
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
  useEffect(() => { const sub = AppState.addEventListener('change', st => { if (st === 'background') Store.flush(); if (st === 'active') { refreshDevice(); checkTrash(); } }); return () => sub.remove(); }, [refreshDevice, checkTrash]);
  useEffect(() => { if (saved && access !== 'denied') checkTrash(); }, [!!saved, access]);
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (screen.name !== 'home' && screen.name !== 'welcome' && screen.name !== 'access') { setScreen({ name: 'home' }); return true; } return false; }); return () => sub.remove(); }, [screen]);

  useEffect(() => { if (!storage || !saved || saved.storageLog.some(x => x.tag === 'baseline')) return;
    commit(s => ({ ...s, statsSince: s.statsSince || Date.now(), storageLog: [{ at: Date.now(), used: storage.total - storage.free, total: storage.total, tag: 'baseline' as const }, ...s.storageLog] })); }, [storage, !!saved]);
  const removedIds = useMemo(() => new Set(Object.values(saved?.removed || {}).filter(r => !r.restored).map(r => r.id)), [saved?.removed]);
  const live = useMemo(() => (items || []).filter(m => !removedIds.has(m.id)), [items, removedIds]);
  const byId = useMemo(() => new Map(live.map(m => [m.id, m])), [live]);
  const decks = useMemo(() => L.buildDecks(live), [live]);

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
      default: return <Home otd={{ offset: otdOffset, setOffset: setOtdOffset, week: otdWeek, setWeek: setOtdWeek }} more={{ open: moreOpen, setOpen: setMoreOpen }} S={S} live={live} decks={decks} byId={byId} today={today} storage={storage} trash={trash} totals={totals} pile={pile} pileBytes={pileBytes} sortedCount={sortedCount}
        access={access} loading={loading || items === null} update={update} say={say} go={setScreen}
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

/* ---------------- screens ---------------- */
/**
 * The same top bar on every page: [left side] [Lil, centred] [right side]. Both sides get equal flex so Lil stays in the
 * middle; with Show Lil off the sides simply meet in the middle (and the bottom edge is flat). The bar's surface runs up
 * under the status bar (it pads by the top inset itself). Its bottom edge is flat except for a rounded cradle under Lil.
 * Headroom above Lil (LIL_HEAD) leaves space for the bounce, hops, spins and floating hearts, so guy is never clipped.
 */
const LIL_SIZE = 56, LIL_HEAD = 24, LIL_COL = LIL_SIZE + 8;
const BUMP_D = 24;   // how far the rounded cradle under Lil dips below the flat edge
const BUMP_W = 56;   // half-width of the cradle where it leaves the flat edge
const LIL_SINK = 18; // Lil sits this much lower than the side content, down into the cradle
/** Header surface: flat bottom edge everywhere except a rounded bump under Lil (centre). */
function HeaderShape({ w, h, bump }: { w: number; h: number; bump: boolean }) {
  const cx = w / 2, a = BUMP_W, r = LIL_SIZE / 2 + 4, y = h, d = BUMP_D;
  const edge = bump
    ? `M0 ${y} H${cx - a} C${cx - a + 22} ${y} ${cx - r} ${y + d} ${cx} ${y + d} C${cx + r} ${y + d} ${cx + a - 22} ${y} ${cx + a} ${y} H${w}`
    : `M0 ${y} H${w}`;
  return (
    <Svg width={w} height={h + (bump ? d : 0) + 1} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      <Path d={`${edge} V0 H0 Z`} fill={C.card} />
      <Path d={edge} fill="none" stroke={C.line} strokeWidth={1} />
    </Svg>);
}
function TopBar({ S, left, right, style }: { S: Store.Saved; left?: React.ReactNode; right?: React.ReactNode; style?: any }) {
  const on = S.settings.lilOn;
  const top = useSafeAreaInsets().top;
  const [size, setSize] = useState({ w: 0, h: 0 });
  return (
    <View style={[{ zIndex: 10, paddingBottom: on ? BUMP_D : 0, marginBottom: 4 }, style]}
      onLayout={e => { const { width, height } = e.nativeEvent.layout; if (width !== size.w || height !== size.h) setSize({ w: width, h: height }); }}>
      {size.w ? <HeaderShape w={size.w} h={size.h - (on ? BUMP_D : 0)} bump={on} /> : null}
      <View style={[st.topBar, { paddingTop: top + (on ? LIL_HEAD : 10) }]} testID="topbar">
        <View style={[st.row, { flex: 1, minWidth: 0 }]}>{left}</View>
        {on ? <View style={{ width: LIL_COL, alignItems: 'center', marginBottom: -LIL_SINK }}><Mascot size={LIL_SIZE} calm={S.settings.lilCalm} outline={themeName() === 'light' ? 'rgba(30,27,58,0.28)' : undefined} /></View> : <View style={{ width: 16 }} />}
        <View style={[st.row, { flex: 1, minWidth: 0, justifyContent: 'flex-end' }]}>{right}</View>
      </View>
    </View>);
}
/** Small stat block in the top bar: a label on top, the value under it. */
function Stat({ label, value, align = 'left', testID }: { label: string; value: string; align?: 'left' | 'right'; testID?: string }) {
  const gap = useWindowDimensions().width < 400 ? 10 : 14; // clear space from Back / Pile, and still fits at 360dp
  return (
    <View style={{ marginHorizontal: gap, alignItems: align === 'left' ? 'flex-start' : 'flex-end', flexShrink: 1 }} testID={testID}>
      <Text style={st.statLabel} numberOfLines={1}>{label}</Text><Text style={st.statValue} numberOfLines={1}>{value}</Text>
    </View>);
}
const Back = ({ onPress }: { onPress: () => void }) => <Pressable onPress={onPress} style={[st.chip, { marginLeft: 0 }]} testID="back" accessibilityLabel="Back"><Text style={T.b}>‹</Text></Pressable>;
/** Page title under the top bar. */
function Heading({ title, sub }: { title: string; sub?: string }) {
  return <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 }}><Text style={T.h2}>{title}</Text>{sub ? <Text style={T.s}>{sub}</Text> : null}</View>;
}
function BackupNotice({ compact }: { compact?: boolean }) {
  return (
    <Card style={{ borderWidth: 1, borderColor: C.warnLine, backgroundColor: C.warnBg }}>
      <Text style={[T.h2, { color: C.warn, fontSize: compact ? 16 : 19 }]}>Before you remove anything</Text>
      <Text style={[T.b, { marginTop: 6 }]}>Removing a photo or video here takes it off <Text style={{ fontWeight: '700' }}>this phone</Text>. It does not touch the copy in Google Photos.</Text>
      <Text style={[T.b, { marginTop: 6 }]}>This app <Text style={{ fontWeight: '700' }}>can’t tell</Text> whether an item has been backed up. Android doesn’t share that with other apps. Before removing, open <Text style={{ fontWeight: '700' }}>Google Photos → your profile picture → Backup</Text> and check it says <Text style={{ fontWeight: '700' }}>Backup complete</Text>.</Text>
      {!compact ? <Text style={[T.m, { marginTop: 6 }]}>Also note: if Google Photos’ own “Free up space” or a sync setting is on, deleting a local copy can behave differently. Check backup first and you’ll be fine.</Text> : null}
    </Card>
  );
}
function Welcome({ onDone }: { onDone: () => void }) {
  return (
    <ScrollView contentContainerStyle={st.pad}>
      <Text style={[T.h1, { marginTop: 12 }]}>Swipe Clean</Text>
      <Text style={[T.b, { color: C.mut, marginVertical: 8 }]}>Go through your phone’s photos and videos at your own pace. Swipe right to keep, left to put it on your Remove pile. You decide every single one. The app never picks for you.</Text>
      <BackupNotice />
      <Card><Text style={T.b}>Nothing leaves your phone unless you tap ⇪ Share and pick an app yourself. The only time it goes online is {UPDATE_CHECK_SHORT}, or to download an update when you tap Download.</Text></Card>
      <Btn kind="pri" title="I understand. Continue" onPress={onDone} testID="welcome-continue" />
    </ScrollView>
  );
}
function AccessScreen({ onAsk }: { onAsk: () => void }) {
  return (
    <ScrollView contentContainerStyle={st.pad}>
      <Text style={[T.h1, { marginTop: 12 }]}>Allow access to photos & videos</Text>
      <Text style={[T.b, { color: C.mut, marginVertical: 8 }]}>Android will ask. Choose <Text style={{ fontWeight: '700', color: C.ink }}>Allow all</Text> to sort everything, or <Text style={{ fontWeight: '700', color: C.ink }}>Select photos and videos</Text> to sort just some. You can change this later.</Text>
      <Text style={[T.m, { marginBottom: 8 }]}>Read access can’t remove anything. Removing always shows a separate Android confirmation that you have to approve.</Text>
      <Btn kind="pri" title="Continue" onPress={onAsk} testID="ask-access" />
      <Btn kind="ghost" title="Open app settings" onPress={() => Linking.openSettings()} />
    </ScrollView>
  );
}
function GradCard({ children, colors = G.ring, style }: { children: React.ReactNode; colors?: readonly [string, string, ...string[]]; style?: any }) {
  return <LinearGradient colors={colors as any} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: 20, padding: 16, marginVertical: 6, borderWidth: 1, borderColor: C.gradLine }, style]}>{children}</LinearGradient>;
}
function Home(p: { otd: { offset: number; setOffset: (n: number) => void; week: boolean; setWeek: (b: boolean) => void }; more: { open: boolean; setOpen: (b: boolean) => void };
  S: Store.Saved; live: L.Media[]; decks: L.Deck[]; byId: Map<string, L.Media>; today: L.DayLog; storage: { total: number; free: number } | null; trash: { supported: boolean; bytes: number; count: number } | null;
  totals: { trash: number; delete: number; label: string }; pile: L.Media[]; pileBytes: number; sortedCount: number; access: Access; loading: boolean; update: UpdateInfo | null; say: (m: string) => void; go: (s: Screen) => void; onMoreAccess: () => void }) {
  const { S, today } = p;
  const goalMs = Cal.goalMs(S.settings.goalMin), streak = L.streak(S.days), monthDays = L.daysThisMonth(S.days);
  // Home Calendar row: recompute this month's goal-day count only when the saved days, the goal or the month change.
  const nowYm = Cal.ymOf(Date.now()), calMonth = nowYm.y * 12 + nowYm.m;
  const calGoalDays = useMemo(() => Cal.monthSummary(Cal.ymOf(Date.now()), S.days, S.settings.goalMin).goalDays, [S.days, S.settings.goalMin, calMonth]);
  const pct = p.live.length ? p.live.filter(m => L.isFinal(S.decisions[m.id])).length / p.live.length : 0;
  const date = new Date(); date.setHours(12, 0, 0, 0); date.setDate(date.getDate() + p.otd.offset);
  const groups = L.onThisDayGroups(p.live, date, p.otd.week ? 3 : 0);
  const allOtd = groups.flatMap(g => g.items);
  const dayTitle = p.otd.week ? `The week around ${L.fmtShortDay(date.getTime())}` : (p.otd.offset === 0 ? 'Today, ' : '') + L.fmtShortDay(date.getTime());
  const mkDeck = (id: string, title: string, its: L.Media[]): L.Deck => ({ id, title, subtitle: '', ids: its.map(m => m.id), labels: Object.fromEntries(its.map(m => [m.id, `${new Date(date).getFullYear() - new Date(m.takenAt).getFullYear()} yr ago · ${L.fmtShortDay(m.takenAt)}, ${new Date(m.takenAt).getFullYear()}`])) });
  const ms = useMemo(() => L.months(p.live, S.decisions), [p.live, S.decisions]);
  const monthsDone = ms.filter(m => m.reviewed).length;
  const later = p.live.filter(m => S.decisions[m.id] === 'later');
  const sections: [string, L.Deck['group']][] = [['Sort', 'main'], ['Moments', 'moments'], ['By kind', 'kinds'], ['Folders', 'folders']];
  return (
    <View style={{ flex: 1 }}>
    <TopBar S={S} left={<Text style={[T.h1, { color: C.ink, fontSize: 22 }]} numberOfLines={1}>Swipe <Text style={{ color: C.acc }}>Clean</Text></Text>}
      right={<><Pressable onPress={() => p.go({ name: 'settings' })} style={st.chip} accessibilityLabel="Settings"><Text style={T.m}>⚙︎</Text></Pressable>
        <Pressable onPress={() => p.go({ name: 'about' })} style={st.chip}><Text style={T.m}>Privacy</Text></Pressable></>} />
    <ScrollView contentContainerStyle={[st.pad, { paddingTop: 4 }]}>
      {p.update ? <Card style={{ borderColor: C.acc, borderWidth: 1 }}><Text style={T.b}>Version {p.update.versionName} is available.</Text><UpdateBtn u={p.update} title="Download update" say={p.say} /></Card> : null}
      {p.access === 'partial' ? <Card><Text style={T.b}>You’ve given access to some photos and videos only.</Text><Btn title="Choose more" onPress={p.onMoreAccess} /></Card> : null}

      {/* HOME DECK: On this day */}
      <GradCard colors={G.hero}>
        <Text style={[T.s, { color: C.heroInk, letterSpacing: 1 }]}>ON THIS DAY</Text>
        <View style={[st.row, { marginTop: 4 }]}>
          <Pressable testID="otd-prev" onPress={() => p.otd.setOffset(p.otd.offset - (p.otd.week ? 7 : 1))} style={st.arrow}><Text style={T.h2}>‹</Text></Pressable>
          <View style={{ flex: 1, alignItems: 'center' }}><Text style={[T.h2, { fontSize: 21 }]}>{dayTitle}</Text>
            <Text style={[T.s, { color: C.heroInk }]}>{allOtd.length ? `${allOtd.length} from ${groups.length} earlier year${groups.length > 1 ? 's' : ''}` : 'Nothing from earlier years'}</Text></View>
          <Pressable testID="otd-next" onPress={() => p.otd.setOffset(p.otd.offset + (p.otd.week ? 7 : 1))} style={st.arrow}><Text style={T.h2}>›</Text></Pressable>
        </View>
        <View style={[st.row, { justifyContent: 'center', marginTop: 8 }]}>
          <Pressable onPress={() => p.otd.setWeek(false)} style={[st.seg, !p.otd.week && st.segOn]}><Text style={[T.m, !p.otd.week && st.segTxt]}>This day</Text></Pressable>
          <Pressable onPress={() => p.otd.setWeek(true)} style={[st.seg, p.otd.week && st.segOn]}><Text style={[T.m, p.otd.week && st.segTxt]}>This week</Text></Pressable>
          {p.otd.offset !== 0 ? <Pressable onPress={() => p.otd.setOffset(0)} style={st.seg}><Text style={T.m}>Back to today</Text></Pressable> : null}
        </View>
        {groups.map(g => { const left = g.items.filter(m => !S.decisions[m.id]).length; return (
          <Pressable key={g.year} testID={'otd-year-' + g.year} onPress={() => p.go({ name: 'swipe', deck: mkDeck('otd:' + g.year, `${g.year} · ${dayTitle}`, g.items) })} style={st.yearRow}>
            <View style={{ width: 74 }}><Text style={[T.h2, { fontSize: 18 }]}>{g.year}</Text><Text style={T.s}>{g.ago} yr ago</Text></View>
            <View style={[st.row, { flex: 1 }]}>{g.items.slice(0, 4).map(m => <Thumb key={m.id} uri={m.uri} size={200} style={st.mini} badge={m.type === 'VIDEO' ? '▶' : undefined} />)}</View>
            <View style={{ alignItems: 'flex-end' }}><Text style={T.b}>{left ? `${left} left` : '✓'}</Text><Text style={T.s}>{g.items.length} items</Text></View>
          </Pressable>); })}
        {allOtd.length ? <Btn kind="pri" testID="otd-all" title={`Sort all ${allOtd.filter(m => !S.decisions[m.id]).length} from ${p.otd.week ? 'this week' : 'this day'}`} onPress={() => p.go({ name: 'swipe', deck: mkDeck('otd:all', dayTitle, allOtd) })} style={{ marginTop: 10 }} /> : null}
      </GradCard>

      {/* calm progress */}
      <GradCard style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Ring pct={pct} size={104} color={C.keep}><Text style={[T.h2, { fontSize: 20 }]}>{Math.floor(pct * 100)}%</Text><Text style={T.s}>reviewed</Text></Ring>
        <View style={{ flex: 1, marginLeft: 14 }}>
          <View style={st.row}><Ring pct={today.activeMs / goalMs} size={30} stroke={4} color={C.acc2} /><Text style={[T.b, { marginLeft: 8 }]}>Today {Math.floor(today.activeMs / 60000)} of {S.settings.goalMin} min</Text></View>
          <Text style={[T.m, { marginTop: 4 }]}>{today.decided} sorted · {L.fmtBytes(today.trashedBytes + today.deletedBytes)} cleared today</Text>
          <Text style={[T.m, { marginTop: 2 }]}>{monthsDone} of {ms.length} months reviewed</Text>
          {S.settings.showStreak && (streak >= 2 || monthDays) ? <Text style={[T.s, { marginTop: 2 }]}>{streak >= 2 ? `${streak} days in a row · ` : ''}{monthDays} day{monthDays === 1 ? '' : 's'} this month</Text> : null}
        </View>
      </GradCard>

      <Card>
        <Text style={T.m}>This phone</Text>
        {p.storage ? <>
          <Text style={[T.b, { marginVertical: 4 }]}>{L.fmtBytes(p.storage.total - p.storage.free)} used of {L.fmtBytes(p.storage.total)} · {L.fmtBytes(p.storage.free)} free</Text>
          <Bar pct={(p.storage.total - p.storage.free) / p.storage.total} color={C.acc2} h={8} />
        </> : <Text style={T.b}>Storage info not available</Text>}
        <Text style={[T.b, { marginTop: 8 }]}>Cleared with Swipe Clean: <Text style={{ fontWeight: '700', color: C.keep }}>{L.fmtBytes(p.totals.trash + p.totals.delete)}</Text></Text>
        {p.totals.trash ? <Text style={T.m}>{L.fmtBytes(p.totals.trash)} of that is still in Android’s trash{p.totals.label ? ` (${p.totals.label})` : ''} and still takes up space until the trash is emptied, by Android on that date or sooner by you in your Gallery or Files app.</Text> : null}
        {p.trash?.supported && p.trash.count ? <Text style={[T.s, { marginTop: 4 }]}>Trash right now (all apps): {p.trash.count} items · {L.fmtBytes(p.trash.bytes)} still using space</Text> : null}
      </Card>

      <View style={st.row}>
        <Pressable style={{ flex: 1 }} onPress={() => p.go({ name: 'pile' })} testID="open-pile"><Card style={{ marginRight: 4, borderLeftWidth: 3, borderLeftColor: C.remove }}>
          <Text style={[T.b, { fontWeight: '700' }]}>Remove pile</Text><Text style={T.s}>{p.pile.length ? `${p.pile.length} · ${L.fmtBytes(p.pileBytes)}` : 'Empty'}</Text></Card></Pressable>
        <Pressable style={{ flex: 1 }} onPress={() => p.go({ name: 'swipe', deck: { id: 'later', title: 'Decide later', subtitle: '', ids: later.map(m => m.id), laterDeck: true } })} testID="open-later"><Card style={{ marginLeft: 4, borderLeftWidth: 3, borderLeftColor: C.later }}>
          <Text style={[T.b, { fontWeight: '700' }]}>Decide later</Text><Text style={T.s}>{later.length ? `${later.length} waiting` : 'Empty'}</Text></Card></Pressable>
      </View>
      <Pressable onPress={() => p.go({ name: 'stats' })} testID="open-stats"><Card style={{ ...st.row, borderLeftWidth: 3, borderLeftColor: C.keep }}>
        <View style={{ flex: 1 }}><Text style={[T.b, { fontWeight: '700' }]}>Stats</Text><Text style={T.s}>{(() => { const a = Stats.summary(Stats.daily(S.removed, S.days)).all; return a.bytes ? `${L.fmtBytes(a.bytes)} moved to trash or deleted · ${L.fmtBytes(a.freedBytes)} fully freed` : 'Space removed per day, and your running total'; })()}</Text></View><Text style={T.h2}>›</Text></Card></Pressable>
      <Pressable onPress={() => p.go({ name: 'calendar' })} testID="open-calendar" accessibilityRole="button" accessibilityLabel="Calendar of goal days"><Card style={{ ...st.row, borderLeftWidth: 3, borderLeftColor: C.acc }}>
        <CalIcon size={22} color={C.acc} />
        <View style={{ flex: 1, marginLeft: 12 }}><Text style={[T.b, { fontWeight: '700' }]}>Calendar</Text><Text style={T.s}>{`${calGoalDays} goal day${calGoalDays === 1 ? '' : 's'} this month · see every day`}</Text></View><Text style={T.h2}>›</Text></Card></Pressable>
      <Pressable onPress={() => p.go({ name: 'months' })} testID="open-months"><Card style={{ ...st.row, borderLeftWidth: 3, borderLeftColor: C.teal }}>
        <View style={{ flex: 1 }}><Text style={[T.b, { fontWeight: '700' }]}>Month by month</Text><Text style={T.s}>{monthsDone} of {ms.length} reviewed · one month at a time</Text></View><Text style={T.h2}>›</Text></Card></Pressable>
      {Object.keys(S.removed).length ? <Pressable onPress={() => p.go({ name: 'removed' })}><Text style={[T.m, { textAlign: 'center', marginVertical: 4 }]}>Removed history · put back from trash ›</Text></Pressable> : null}

      {p.loading ? <View style={{ padding: 30 }}><ActivityIndicator color={C.acc} /><Text style={[T.m, { textAlign: 'center', marginTop: 8 }]}>Reading your photos and videos on this phone…</Text></View> : null}
      {!p.loading && !p.live.length ? <Text style={[T.m, { textAlign: 'center', marginTop: 20 }]}>No photos or videos found.</Text> : null}
      <Pressable onPress={() => p.more.setOpen(!p.more.open)} testID="more-decks"><Text style={[T.m, { marginTop: 14, textTransform: 'uppercase', letterSpacing: 1 }]}>More ways to sort {p.more.open ? '▾' : '▸'}</Text></Pressable>
      {p.more.open ? sections.map(([title, g]) => { const ds = p.decks.filter(d => d.group === g && d.id !== 'otd'); if (!ds.length) return null; return (
        <View key={title}><Text style={[T.s, { marginTop: 10, marginBottom: 2 }]}>{title}</Text>
          {(g === 'folders' ? ds.slice(0, 12) : ds).map(d => { const s = L.deckStats(d, p.byId, S.decisions); return (
            <Pressable key={d.id} onPress={() => p.go(d.compare ? { name: 'compare' } : { name: 'swipe', deck: d })} testID={'deck-' + d.id}><View style={st.deck}>
              <View style={{ flex: 1 }}><Text style={[T.b, { fontWeight: '700' }]}>{d.title}</Text><Text style={T.s}>{d.subtitle}</Text></View>
              <View style={{ alignItems: 'flex-end' }}><Text style={T.b}>{s.left} left</Text><Text style={T.s}>{L.fmtBytes(s.leftBytes)}</Text></View>
            </View></Pressable>); })}
        </View>); }) : null}
      <Text style={[T.s, { textAlign: 'center', marginTop: 16 }]}>Swipe Clean v{VERSION_NAME} · everything stays on this phone</Text>
    </ScrollView>
    </View>
  );
}

function MonthsScreen(p: { live: L.Media[]; S: Store.Saved; commit: (f: (s: Store.Saved) => Store.Saved) => void; go: (s: Screen) => void; onBack: () => void }) {
  const sort = p.S.settings.monthSort;
  let ms = L.months(p.live, p.S.decisions); if (sort === 'size') ms = ms.slice().sort((a, b) => b.bytes - a.bytes);
  const done = ms.filter(m => m.reviewed).length;
  return (
    <View style={{ flex: 1 }}>
      <TopBar S={p.S} left={<><Back onPress={p.onBack} /><Stat label="Months" value={`${done}/${ms.length}`} /></>}
        right={<Pressable onPress={() => p.commit(x => ({ ...x, settings: { ...x.settings, monthSort: sort === 'date' ? 'size' : 'date' } }))} style={st.chip}><Text style={T.m}>Sort: {sort === 'date' ? 'newest' : 'size'}</Text></Pressable>} />
      <View style={{ paddingHorizontal: 14 }}><Bar pct={ms.length ? done / ms.length : 0} color={C.teal} h={5} /></View>
      <Text style={st.under}>Month by month · {done} of {ms.length} months reviewed</Text>
      <FlatList data={ms} keyExtractor={m => m.key} contentContainerStyle={{ padding: 14 }} renderItem={({ item: m }) => (
        <Pressable onPress={() => p.go({ name: 'swipe', deck: { id: 'month:' + m.key, title: m.title, subtitle: '', ids: m.items.map(i => i.id), labels: Object.fromEntries(m.items.map(i => [i.id, L.fmtShortDay(i.takenAt)])) } })}>
          <View style={[st.deck, m.reviewed && { borderLeftWidth: 3, borderLeftColor: C.keep }]}>
            <View style={{ flex: 1 }}><Text style={[T.b, { fontWeight: '700' }]}>{m.title}</Text><Text style={T.s}>{m.count} items · {L.fmtBytes(m.bytes)}{m.later ? ` · ${m.later} for later` : ''}</Text></View>
            {m.reviewed ? <Text style={{ color: C.keep, fontSize: 13 }}>✓ reviewed</Text> : <Text style={T.m}>{m.count - m.done} left</Text>}
          </View></Pressable>)} />
    </View>
  );
}

/** Side-by-side compare for bursts/look-alikes. Nothing is marked best and nothing is pre-selected. */
function CompareScreen(p: { live: L.Media[]; S: Store.Saved; onDecide: (id: string, d: L.Decision) => void; onUndo: () => void; onBack: () => void }) {
  const groups = useMemo(() => L.lookAlikeGroups(p.live), [p.live]);
  const open = groups.filter(g => g.some(m => !p.S.decisions[m.id]));
  const [gi, setGi] = useState(0);
  const g = open[Math.min(gi, Math.max(0, open.length - 1))];
  const Choice = ({ m, d, label, color }: { m: L.Media; d: L.Decision; label: string; color: string }) => { const on = p.S.decisions[m.id] === d; return (
    <Pressable onPress={() => p.onDecide(m.id, d)} style={[st.cmpBtn, on && { backgroundColor: color }]}><Text style={[T.s, { color: on ? C.onAcc : C.ink, fontWeight: on ? '700' : '400' }]}>{label}</Text></Pressable>); };
  return (
    <View style={{ flex: 1 }}>
      <TopBar S={p.S} left={<><Back onPress={p.onBack} /><Stat label="Groups" value={open.length ? `${Math.min(gi, open.length - 1) + 1}/${open.length}` : '0'} /></>}
        right={<><Stat label="Shots" value={String(g ? g.length : 0)} align="right" /><Pressable onPress={p.onUndo} style={st.chip} accessibilityLabel="Undo"><Text style={T.m}>↶</Text></Pressable></>} />
      <Heading title="Compare look-alikes" sub={`${open.length} groups with undecided items · you choose for each one`} />
      {!g ? <Text style={[T.m, { textAlign: 'center', marginTop: 40 }]}>No look-alike groups left to compare.</Text> : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 30 }}>
          <Text style={[T.m, { marginHorizontal: 4, marginBottom: 6 }]}>{L.fmtDay(g[0].takenAt)} · {g.length} shots within {Math.max(1, Math.round((g[g.length - 1].takenAt - g[0].takenAt) / 1000))} s</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {g.map(m => (
              <View key={m.id} style={{ width: '50%', padding: 4 }}>
                <Thumb uri={m.uri} size={600} style={{ aspectRatio: 0.8, borderRadius: 14 }} badge={m.type === 'VIDEO' ? '▶ video' : undefined} />
                <Text style={[T.s, { marginTop: 3 }]}>{L.fmtTime(m.takenAt)} · {L.fmtBytes(m.size)} · {L.fmtRes(m)}</Text>
                <View style={[st.row, { marginTop: 4 }]}><Choice m={m} d="keep" label="Keep" color={C.keep} /><Choice m={m} d="remove" label="Remove pile" color={C.remove} /><Choice m={m} d="later" label="Later" color={C.later} /></View>
              </View>))}
          </View>
          <View style={[st.row, { marginTop: 10 }]}>
            <Btn title="‹ Previous group" onPress={() => setGi(Math.max(0, gi - 1))} style={{ flex: 1, marginRight: 4 }} disabled={gi === 0} />
            <Btn title="Next group ›" kind="pri" onPress={() => setGi(Math.min(open.length - 1, gi + 1))} style={{ flex: 1, marginLeft: 4 }} />
          </View>
          <Text style={[T.s, { textAlign: 'center' }]}>Items you leave untouched stay undecided.</Text>
        </ScrollView>)}
    </View>
  );
}

function SwipeScreen(p: { deck?: L.Deck; S: Store.Saved; byId: Map<string, L.Media>; today: L.DayLog; onDecide: (id: string, d: L.Decision) => void; onUndo: () => void; onBack: () => void; onPile: () => void; pileCount: number; onSound: (on: boolean) => void }) {
  const ref = useRef<CardHandle>(null);
  if (!p.deck) return <View style={st.pad}><Btn title="‹ Back" onPress={p.onBack} /></View>;
  const q = L.queueFor(p.deck, p.S.decisions, p.S.front).filter(id => p.byId.has(id));
  const stats = L.deckStats(p.deck, p.byId, p.S.decisions);
  const done = stats.total - stats.left;
  const [a, b] = [p.byId.get(q[0]), p.byId.get(q[1])];
  const goal = p.S.settings.goalMin, mins = Math.floor(p.today.activeMs / 60000);
  return (
    <LinearGradient colors={G.bg as any} style={{ flex: 1, paddingHorizontal: 14 }}>
      <TopBar S={p.S} style={{ marginHorizontal: -14 }} left={<><Back onPress={p.onBack} /><Stat label="Photos" value={`${done}/${stats.total}`} testID="stat-photos" /></>}
        right={<><Stat label="Minutes" value={`${mins}/${goal}`} align="right" testID="stat-minutes" /><Pressable onPress={p.onPile} style={[st.chip, { marginLeft: 0, paddingHorizontal: 11, backgroundColor: C.pileBg }]}><Text style={[T.m, { color: C.remove }]}>Pile {p.pileCount}</Text></Pressable></>} />
      <Bar pct={stats.total ? done / stats.total : 0} color={C.keep} h={4} />
      <Text style={[st.under, { paddingHorizontal: 0 }]} numberOfLines={1} testID="deck-title">{p.deck.title}{stats.later && !p.deck.laterDeck ? ` · ${stats.later} for later` : ''}</Text>
      <View style={{ flex: 1, marginTop: 6, marginBottom: 12 }}>
        {!a ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={T.h2}>{p.deck.laterDeck ? 'Nothing waiting for later' : 'All sorted here'}</Text>
          <Text style={[T.m, { marginTop: 6, textAlign: 'center' }]}>{p.pileCount ? `${p.pileCount} items are waiting in your Remove pile. Nothing has been removed.` : 'All done for this one.'}</Text>
          {p.pileCount ? <Btn title="Review Remove pile" kind="pri" onPress={p.onPile} style={{ marginTop: 12, alignSelf: 'stretch' }} /> : null}
          <Btn title="Back" onPress={p.onBack} style={{ alignSelf: 'stretch' }} />
        </View> : null}
        {b ? <SwipeCard key={b.id} item={b} top={false} soundOn={p.S.settings.soundOn} onSound={p.onSound} recent={L.isRecent(b, p.S.settings.cautionDays)} label={p.deck.labels?.[b.id]} onDecide={() => {}} /> : null}
        {a ? <SwipeCard key={a.id} ref={ref} item={a} top soundOn={p.S.settings.soundOn} onSound={p.onSound} recent={L.isRecent(a, p.S.settings.cautionDays)} label={p.deck.labels?.[a.id]} onDecide={d => p.onDecide(a.id, d)} /> : null}
      </View>
      <View style={[st.row, { justifyContent: 'center', paddingBottom: 4 }]}>
        <Pressable testID="btn-remove" accessibilityLabel="Add to Remove pile" disabled={!a} onPress={() => ref.current?.fling('remove')} style={[st.round, { borderColor: C.remove, backgroundColor: C.removeBg }]}><Text style={{ color: C.remove, fontSize: 26 }}>✕</Text></Pressable>
        <View style={{ alignItems: 'center', marginHorizontal: 14 }}>
          <Pressable testID="btn-later" accessibilityLabel="Decide later" disabled={!a || p.deck.laterDeck} onPress={() => ref.current?.fling('later')} style={[st.round, { width: 50, height: 50, borderColor: C.later, backgroundColor: C.laterBg, opacity: p.deck.laterDeck ? 0.3 : 1 }]}><Text style={{ color: C.later, fontSize: 16 }}>⏱</Text></Pressable>
          <View style={[st.row, { marginTop: 6 }]}>
            <Pressable testID="btn-undo" accessibilityLabel="Undo" onPress={p.onUndo} style={[st.round, { width: 42, height: 42, borderColor: C.line }]}><Text style={{ color: C.mut, fontSize: 18 }}>↶</Text></Pressable>
            {/* Share: opens Android's share sheet for the current item only. Not a decision; the card stays put. */}
            <Pressable testID="btn-share" accessibilityLabel="Share this item" disabled={!a} hitSlop={4}
              onPress={() => { if (a) shareItem(a).catch(e => Alert.alert('Couldn’t share', String(e?.message || e))); }}
              style={[st.round, { width: 42, height: 42, borderColor: C.teal, backgroundColor: C.shareBg, marginLeft: 8, opacity: a ? 1 : 0.3 }]}><Text style={{ color: C.teal, fontSize: 17 }}>⇪</Text></Pressable>
          </View>
        </View>
        <Pressable testID="btn-keep" accessibilityLabel="Keep on phone" disabled={!a} onPress={() => ref.current?.fling('keep')} style={[st.round, { borderColor: C.keep, backgroundColor: C.keepBg }]}><Text style={{ color: C.keep, fontSize: 26 }}>♥</Text></Pressable>
      </View>
      <Text style={[T.s, { textAlign: 'center', marginBottom: 6 }]}>← Remove pile · ⏱ Decide later · ⇪ Share · Keep on phone →</Text>
    </LinearGradient>
  );
}

/** Small calendar glyph (drawn, so it looks the same on every phone and in both themes). */
function CalIcon({ size = 22, color }: { size?: number; color: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M4 6.5h16v13H4z" /><Path d="M4 10.5h16" /><Path d="M8 3.5v4M16 3.5v4" /><Path d="M8.5 14.5h1M12 14.5h1M15.5 14.5h1" /></Svg>;
}
/** Calendar of goal days (read-only). Goal day = active sorting time reached the daily goal (Settings), the same test as the goal message. */
function CalendarScreen(p: { S: Store.Saved; onBack: () => void }) {
  // `now` lives in state and is refreshed just after the next local midnight (and whenever the app comes back to the
  // foreground), so a screen left open past midnight rolls "today" and the month limit over to the new day.
  const [now, setNow] = useState(() => Date.now()); const cur = Cal.ymOf(now); const goalMin = p.S.settings.goalMin;
  useEffect(() => {
    const refresh = () => setNow(Date.now()); // always a new value, so the effect re-arms even if the timer fires a hair early
    const d = new Date(now); const nextMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    const timer = setTimeout(refresh, Math.max(1000, nextMidnight - now + 1000));
    const sub = AppState.addEventListener('change', st => { if (st === 'active') refresh(); });
    return () => { clearTimeout(timer); sub.remove(); };
  }, [now]);
  const [ym, setYm] = useState(cur); const [sel, setSel] = useState<string | null>(null);
  const log = useMemo(() => Stats.daily(p.S.removed, p.S.days, now), [p.S.removed, p.S.days, now]);
  const first = useMemo(() => Cal.earliestMonth(p.S.days, log, now), [p.S.days, log, now]);
  const rows = Cal.monthGrid(ym), sum = Cal.monthSummary(ym, p.S.days, goalMin), todayK = L.dayKey(now);
  const canPrev = Cal.ymIndex(ym) > Cal.ymIndex(first), canNext = Cal.ymIndex(ym) < Cal.ymIndex(cur);
  const go = (d: number) => { setYm(Cal.shiftMonth(ym, d)); setSel(null); };
  const det = sel ? Cal.dayDetail(sel, p.S.days, log, goalMin) : null; // go() clears sel on a month change, so sel is always in ym
  const dayTime = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12).getTime(); };
  const dot = (state: Cal.DayState, size: number) => ({ width: size, height: size, borderRadius: size / 2, alignItems: 'center' as const, justifyContent: 'center' as const,
    backgroundColor: state === 'goal' ? C.keep : 'transparent', borderWidth: state === 'some' ? 2 : 0, borderColor: C.acc });
  return (
    <View style={{ flex: 1 }}>
    <TopBar S={p.S} left={<><Back onPress={p.onBack} /><Stat label="Goal days" value={String(sum.goalDays)} /></>} />
    <Heading title="Calendar" sub="Days you reached your daily goal" />
    <ScrollView contentContainerStyle={[st.pad, { paddingTop: 0 }]}>
      <Card>
        <View style={st.row}>
          <Pressable testID="cal-prev" accessibilityLabel="Previous month" disabled={!canPrev} onPress={() => go(-1)} style={[st.arrow, !canPrev && { opacity: 0.3 }]}><Text style={T.h2}>‹</Text></Pressable>
          <View style={{ flex: 1, alignItems: 'center' }}><Text testID="cal-title" style={[T.h2, { fontSize: 20 }]}>{Cal.monthTitle(ym)}</Text>
            <Text style={T.s}>{sum.goalDays} goal day{sum.goalDays === 1 ? '' : 's'}{sum.someDays ? ` · ${sum.someDays} other day${sum.someDays === 1 ? '' : 's'} with sorting` : ''}</Text></View>
          <Pressable testID="cal-next" accessibilityLabel="Next month" disabled={!canNext} onPress={() => go(1)} style={[st.arrow, !canNext && { opacity: 0.3 }]}><Text style={T.h2}>›</Text></Pressable>
        </View>
        <View style={[st.row, { marginTop: 12 }]}>{Cal.WEEKDAYS.map((w, i) => <Text key={i} style={[T.s, { flex: 1, textAlign: 'center' }]}>{w}</Text>)}</View>
        {rows.map((r, ri) => <View key={ri} style={[st.row, { marginTop: 4 }]}>{r.map((k, ci) => {
          if (!k) return <View key={ci} style={{ flex: 1, height: 42 }} />;
          const state = Cal.dayState(p.S.days[k], goalMin), n = +k.slice(8), isSel = k === sel;
          return <Pressable key={ci} testID={'cal-day-' + k} onPress={() => setSel(isSel ? null : k)} style={{ flex: 1, height: 42, alignItems: 'center', justifyContent: 'center' }}
            accessibilityLabel={`${L.fmtDay(dayTime(k))}: ${state === 'goal' ? 'goal reached' : state === 'some' ? 'some sorting, goal not reached' : 'no sorting'}`}>
            <View style={[dot(state, 36), k === todayK && state !== 'some' && { borderWidth: 2, borderColor: C.ink }, isSel && { borderWidth: 3, borderColor: C.ink }]}>
              <Text style={{ color: state === 'goal' ? C.onAcc : C.ink, fontSize: 14, fontWeight: state === 'goal' || k === todayK ? '700' : '400' }}>{n}</Text></View>
          </Pressable>; })}</View>)}
      </Card>
      <Card>
        <Text style={[T.m, { marginBottom: 6 }]}>Key</Text>
        <View style={[st.row, { marginVertical: 3 }]}><View style={dot('goal', 22)}><Text style={{ color: C.onAcc, fontSize: 11, fontWeight: '700' }}>1</Text></View><Text style={[T.b, { marginLeft: 10, flex: 1 }]}>Goal reached ({goalMin} min or more of sorting)</Text></View>
        <View style={[st.row, { marginVertical: 3 }]}><View style={dot('some', 22)}><Text style={{ color: C.ink, fontSize: 11 }}>1</Text></View><Text style={[T.b, { marginLeft: 10, flex: 1 }]}>Some sorting, under the goal</Text></View>
        <View style={[st.row, { marginVertical: 3 }]}><View style={dot('none', 22)}><Text style={{ color: C.ink, fontSize: 11 }}>1</Text></View><Text style={[T.b, { marginLeft: 10, flex: 1 }]}>No sorting</Text></View>
        <Text style={[T.s, { marginTop: 6 }]}>Uses your current daily goal from Settings. Tap a day for details.</Text>
      </Card>
      {det ? <View testID="cal-detail"><Card>
        <Text style={[T.b, { fontWeight: '700' }]}>{L.fmtDay(dayTime(det.key))}</Text>
        <Text style={T.b}>{det.state === 'goal' ? 'Goal reached' : det.state === 'some' ? 'Some sorting, under the goal' : 'No sorting recorded'}</Text>
        {det.state !== 'none' ? <Text style={T.m}>{det.sorted} sorted · {det.minutes} of {goalMin} min</Text> : null}
        <Text style={[T.m, { marginTop: 2 }]}>{det.hasRemoval ? `${L.fmtBytes(det.removedBytes)} moved to trash or deleted (${det.photos} photo${det.photos === 1 ? '' : 's'}, ${det.videos} video${det.videos === 1 ? '' : 's'})` : 'No removals recorded'}</Text>
      </Card></View> : null}
    </ScrollView>
    </View>
  );
}

function StatsScreen(p: { S: Store.Saved; storage: { total: number; free: number } | null; say: (m: string, ms?: number) => void; untracked: number; onOpen: () => void; onBack: () => void }) {
  const [period, setPeriod] = useState<Stats.Period>('day');
  useEffect(() => { p.onOpen(); }, []);
  const now = Date.now();
  const ts = Stats.trashSummary(p.S.removed, now);
  const log = useMemo(() => Stats.daily(p.S.removed, p.S.days, now), [p.S.removed, p.S.days]);
  const sm = Stats.summary(log, now); const bars = Stats.series(log, period, now); const max = Math.max(1, ...bars.map(b => b.bytes));
  const restored = Object.values(p.S.removed).filter(r => r.restored).length;
  const oldest = Object.values(p.S.removed).reduce((a, r) => Math.min(a, r.at || Infinity), Infinity);
  const inTrash = sm.all.bytes - sm.all.freedBytes;
  const when = (t: number) => { const d = new Date(t); return L.dayKey(t) === L.dayKey(now) ? `today ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : L.fmtShortDay(t); };
  const base = p.S.storageLog.find(x => x.tag === 'baseline'); const lastAfter = [...p.S.storageLog].reverse().find(x => x.tag === 'after');
  const lastBefore = lastAfter ? [...p.S.storageLog].reverse().find(x => x.tag === 'before' && x.at <= lastAfter.at) : undefined;
  const PHONE = 512e9; const split = sm.all.bytes ? sm.all.photoBytes / sm.all.bytes : 0;
  const Tile = ({ label, t }: { label: string; t: Stats.Totals }) => (
    <View style={{ flex: 1, backgroundColor: C.card2, borderRadius: 14, padding: 10, margin: 3 }}>
      <Text style={T.s}>{label}</Text><Text style={[T.b, { fontWeight: '700', color: C.keep }]}>{L.fmtBytes(t.bytes)}</Text>
      <Text style={T.s}>{t.photos} photos · {t.videos} videos</Text></View>);
  const exportCsv = async (share: boolean) => {
    if (!native) return; const name = `swipeclean-stats-${L.dayKey(now)}.csv`;
    try { const u = await native.exportCsv(name, Stats.csv(log), share); p.say(u ? `Saved to Downloads/SwipeClean/${name}` : 'Opened the share sheet', 3500); }
    catch (e: any) { Alert.alert('Couldn’t export', String(e?.message || e)); }
  };
  return (
    <View style={{ flex: 1 }}>
    <TopBar S={p.S} left={<><Back onPress={p.onBack} /><Stat label="Today" value={L.fmtBytes(sm.today.bytes)} /></>} right={<Stat label="All time" value={L.fmtBytes(sm.all.bytes)} align="right" />} />
    <Heading title="Stats" sub="Only counts items Android confirmed removed in its own dialog" />
    <ScrollView contentContainerStyle={[st.pad, { paddingTop: 0 }]}>
      <GradCard colors={G.hero}>
        <View style={{ flex: 1 }}>
          <Text style={T.m}>All time · moved to trash or deleted</Text>
          <Text testID="stats-total" style={{ color: C.ink, fontSize: 40, fontWeight: '800', marginVertical: 2 }}>{L.fmtBytes(sm.all.bytes)}</Text>
          <Text style={T.b}>{sm.all.photos} photos · {sm.all.videos} videos</Text>
          <Text style={[T.b, { marginTop: 6 }]}><Text style={{ color: C.keep, fontWeight: '700' }}>{L.fmtBytes(sm.all.freedBytes)}</Text> fully freed</Text>
          {inTrash > 0 ? <Text testID="stats-in-trash" style={[T.b, { marginTop: 2 }]}><Text style={{ fontWeight: '700' }}>{L.fmtBytes(inTrash)}</Text> in trash{ts.count ? ` (${ts.count} item${ts.count === 1 ? '' : 's'}${ts.firstEmpty ? ', ' + Stats.emptiesLabel(ts) : ''})` : ''}</Text> : null}
          {inTrash > 0 ? <Text style={[T.m, { marginTop: 4 }]}>Items in the trash still take up space. Android empties them on that date, or you can empty the trash sooner in your Gallery or Files app. Either way, Swipe Clean checks the trash when you open it and counts them as freed once they’re gone.</Text> : null}
          {ts.estimatedFreed ? <Text style={[T.s, { marginTop: 4 }]}>{ts.estimatedFreed} item{ts.estimatedFreed === 1 ? '' : 's'} counted as freed by date only: Swipe Clean couldn’t check the trash (it needs full photo and video access), and the 30 days have passed.</Text> : null}
          {ts.lastChecked ? <Text style={[T.s, { marginTop: 4 }]}>Trash last checked {when(ts.lastChecked)}</Text> : null}
        </View>
      </GradCard>
      <View style={st.row}><Tile label="Today" t={sm.today} /><Tile label="This week (from Mon)" t={sm.week} /><Tile label="This month" t={sm.month} /></View>
      <Card>
        <View style={st.row}><Text style={[T.b, { fontWeight: '700', flex: 1 }]}>Moved to trash or deleted</Text>
          {(['day', 'week', 'month'] as const).map(k => <Pressable key={k} testID={'stats-period-' + k} onPress={() => setPeriod(k)} style={[st.chip, { marginLeft: 4, paddingHorizontal: 10, backgroundColor: period === k ? C.selBg : C.card2 }]}>
            <Text style={[T.s, { color: period === k ? C.ink : C.mut }]}>{k === 'day' ? '30 days' : k === 'week' ? 'Weekly' : 'Monthly'}</Text></Pressable>)}</View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, marginTop: 12 }}>
          {bars.map(b => <View key={b.key} style={{ flex: 1, marginHorizontal: period === 'day' ? 1 : 3, height: '100%', justifyContent: 'flex-end' }}>
            <View style={{ height: `${Math.max(b.bytes ? 3 : 1, (b.bytes / max) * 100)}%`, backgroundColor: b.bytes ? C.keep : C.line, borderRadius: 3 }} /></View>)}
        </View>
        <View style={[st.row, { justifyContent: 'space-between', marginTop: 4 }]}><Text style={T.s}>{bars[0]?.label}</Text><Text style={T.s}>peak {L.fmtBytes(max > 1 ? max : 0)}</Text><Text style={T.s}>{bars[bars.length - 1]?.label}</Text></View>
      </Card>
      <Card>
        <Text style={T.b}>Best day: <Text style={{ fontWeight: '700' }}>{sm.best ? `${L.fmtBytes(sm.best.bytes)} on ${new Date(sm.best.date + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : 'none yet'}</Text></Text>
        <Text style={[T.b, { marginTop: 4 }]}>Average per active day: <Text style={{ fontWeight: '700' }}>{L.fmtBytes(sm.avgPerActiveDay)}</Text>{sm.activeDays ? ` (${sm.activeDays} day${sm.activeDays === 1 ? '' : 's'} with removals)` : ''}</Text>
        <Text style={[T.b, { marginTop: 10 }]}>Photos vs videos</Text>
        <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: C.line, marginVertical: 6 }}>
          <View style={{ flex: split, backgroundColor: C.acc }} /><View style={{ flex: sm.all.bytes ? 1 - split : 0, backgroundColor: C.acc2 }} /></View>
        <Text style={T.m}><Text style={{ color: C.acc }}>■</Text> Photos {L.fmtBytes(sm.all.photoBytes)} ({sm.all.photos})   <Text style={{ color: C.acc2 }}>■</Text> Videos {L.fmtBytes(sm.all.videoBytes)} ({sm.all.videos})</Text>
        <Text style={[T.s, { marginTop: 6 }]}>{sm.all.reviewed} items reviewed · {sm.all.minutes} min sorting</Text>
      </Card>
      <Card>
        <Text style={[T.b, { fontWeight: '700' }]}>Against your 512 GB phone</Text>
        <Text style={[T.m, { marginVertical: 4 }]}>{L.fmtBytes(sm.all.bytes)} moved to trash or deleted is {(sm.all.bytes / PHONE * 100).toFixed(2)}% of 512 GB · {L.fmtBytes(sm.all.freedBytes)} fully freed</Text>
        <Bar pct={sm.all.bytes / PHONE} color={C.keep} h={8} />
        {p.storage ? <Text style={[T.b, { marginTop: 8 }]}>Used now: {L.fmtBytes(p.storage.total - p.storage.free)} of {L.fmtBytes(p.storage.total)} ({L.fmtBytes(p.storage.free)} free)</Text> : <Text style={[T.m, { marginTop: 8 }]}>Phone storage isn’t readable right now.</Text>}
        {base && p.storage ? <Text style={T.m}>When stats began ({new Date(base.at).toLocaleDateString()}): {L.fmtBytes(base.used)} used → now {L.fmtBytes(p.storage.total - p.storage.free)}</Text> : null}
        {lastBefore && lastAfter ? <Text style={T.m}>Last removal: {L.fmtBytes(lastBefore.used)} used before → {L.fmtBytes(lastAfter.used)} right after</Text> : null}
        <Text style={[T.s, { marginTop: 4 }]}>Used storage also changes as you take photos, install apps and so on, and trashed items keep using space until the trash empties, so these numbers won’t match the totals exactly.</Text>
      </Card>
      <Card>
        <Text style={T.m}>{isFinite(oldest) ? `Includes every confirmed removal recorded since ${new Date(oldest).toLocaleDateString()}, including those from earlier versions.` : 'Tracking starts with your first removal.'}{restored ? ` ${restored} item${restored === 1 ? '' : 's'} you put back from the trash (here or in another app) ${restored === 1 ? 'isn’t' : 'aren’t'} counted.` : ''} Items you only swiped never count.</Text>
        {ts.recovered ? <Text style={[T.s, { marginTop: 4 }]}>{ts.recovered} item{ts.recovered === 1 ? ' was' : 's were'} moved to the trash with an earlier version that didn’t record {ts.recovered === 1 ? 'it' : 'them'}. Swipe Clean found {ts.recovered === 1 ? 'it' : 'them'} in Android’s trash and added {ts.recovered === 1 ? 'it' : 'them'}; the day is estimated from Android’s empty date.</Text> : null}
        {p.untracked ? <Text style={[T.s, { marginTop: 4 }]}>{p.untracked} item{p.untracked === 1 ? '' : 's'} from your Pile {p.untracked === 1 ? 'is' : 'are'} no longer on this phone but {p.untracked === 1 ? 'wasn’t' : 'weren’t'} recorded at the time, so {p.untracked === 1 ? 'its size isn’t' : 'their size isn’t'} known and {p.untracked === 1 ? 'it isn’t' : 'they aren’t'} counted.</Text> : null}
        <Btn title="Export CSV (save to Downloads + share…)" onPress={() => exportCsv(true)} testID="stats-export" />
        <Btn kind="ghost" title="Just save CSV to Downloads" onPress={() => exportCsv(false)} testID="stats-save" />
        <Text style={T.s}>The CSV stays on this phone unless you pick an app in the share sheet.</Text>
      </Card>
    </ScrollView>
    </View>
  );
}
function PileScreen(p: { pile: L.Media[]; bytes: number; S: Store.Saved; onBack: () => void; onUndo: () => void; onKeep: (id: string) => void; onRemoved: (list: L.Media[], mode: 'trash' | 'delete', st: Trash.Status[]) => void; onSnaps: (s: Stats.StorageSnap[]) => void }) {
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const recent = p.pile.filter(m => L.isRecent(m, p.S.settings.cautionDays)).length;
  const run = async (mode: 'trash' | 'delete') => {
    setSheet(false); if (!native) return;
    if (!native.canTrash) { setResult('Removing needs Android 11 or newer.'); return; }
    const batches = L.chunk(p.pile, BATCH); let ok = 0, bytes = 0, stopped = false;
    let before: { total: number; free: number } | null = null; try { before = await native.storage(); } catch {}
    for (let i = 0; i < batches.length; i++) {
      setBusy(`Batch ${i + 1} of ${batches.length}: waiting for your confirmation in Android’s dialog…`);
      let allowed = false;
      try { allowed = await native.requestSystemAction(batches[i].map(m => m.uri), mode); } catch (e: any) { setResult('Couldn’t open Android’s dialog: ' + (e?.message || e)); stopped = true; break; }
      if (!allowed) { stopped = true; break; }
      const uris = batches[i].map(m => m.uri); let st: Trash.Status[] = [];
      try { st = await native.mediaStatus(uris); } catch {}
      const done = Trash.confirmed(uris, st, mode); // count only what Android actually moved to the trash or deleted
      const gone = batches[i].filter(m => done.has(m.uri));
      p.onRemoved(gone, mode, st); ok += gone.length; bytes += gone.reduce((a, m) => a + m.size, 0);
    }
    setBusy(null);
    if (ok && before) { try { const af = await native.storage(); p.onSnaps([{ at: Date.now() - 1, used: before.total - before.free, total: before.total, tag: 'before' }, { at: Date.now(), used: af.total - af.free, total: af.total, tag: 'after' }]); } catch {} }
    const what = mode === 'trash' ? `moved to Android’s trash (${L.fmtBytes(bytes)}). Trashed items still take up space until the trash is emptied: automatically after about 30 days, or sooner from your Gallery or Files app. Stats notices either way` : `deleted (${L.fmtBytes(bytes)} freed)`;
    setResult(ok ? `${ok} items ${what}.${stopped ? ' You stopped at a batch, so the rest are still on your phone and in your pile.' : ''}` : 'Nothing was removed. Everything is still on your phone and in your pile.');
  };
  return (
    <View style={{ flex: 1 }}>
      <TopBar S={p.S} left={<><Back onPress={p.onBack} /><Stat label="Items" value={String(p.pile.length)} /></>}
        right={<><Stat label="Size" value={L.fmtBytes(p.bytes)} align="right" /><Pressable onPress={p.onUndo} style={st.chip} accessibilityLabel="Undo"><Text style={T.m}>↶</Text></Pressable></>} />
      <Heading title="Remove pile" sub="Tap one to move it back to Keep" />
      {result ? <Card style={{ marginHorizontal: 14 }}><Text style={T.b}>{result}</Text><Btn title="OK" onPress={() => setResult(null)} /></Card> : null}
      <FlatList data={p.pile} keyExtractor={m => m.id} numColumns={3} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 120 }}
        ListEmptyComponent={<Text style={[T.m, { textAlign: 'center', marginTop: 40 }]}>Your Remove pile is empty.</Text>}
        renderItem={({ item }) => (
          <Pressable onPress={() => p.onKeep(item.id)} style={{ width: '33.33%', padding: 3 }} accessibilityLabel={'Move ' + item.filename + ' back to Keep'}>
            <Thumb uri={item.uri} style={{ aspectRatio: 1, borderRadius: 10 }} badge={(item.type === 'VIDEO' ? '▶ ' : '') + L.fmtBytes(item.size)} />
          </Pressable>)} />
      {p.pile.length ? <View style={st.footer}><Btn kind="pri" title={`Remove ${p.pile.length} from phone…`} onPress={() => setSheet(true)} testID="remove-start" /></View> : null}
      <Modal visible={sheet} transparent animationType="slide" onRequestClose={() => setSheet(false)}>
        <View style={st.sheetWrap}><ScrollView style={st.sheet} contentContainerStyle={{ paddingBottom: 30 }}>
          <BackupNotice compact />
          {recent ? <Text style={[T.m, { color: C.warn, marginVertical: 4 }]}>🕒 {recent} of these are from the last {p.S.settings.cautionDays} days. Google Photos may not have backed them up yet. This is only based on the date.</Text> : null}
          <Text style={[T.b, { marginVertical: 8 }]}>Android will show its own confirmation{p.pile.length > BATCH ? ` (${Math.ceil(p.pile.length / BATCH)} times, ${BATCH} at a time)` : ''}. Nothing happens unless you tap Allow there.</Text>
          <Btn kind="pri" title="Move to trash (restorable ~30 days; space freed when trash empties)" onPress={() => run('trash')} testID="mode-trash" />
          <Btn kind="danger" title="Delete permanently (frees space now, can’t undo)" onPress={() => run('delete')} testID="mode-delete" />
          <Btn kind="ghost" title="Cancel" onPress={() => setSheet(false)} />
        </ScrollView></View>
      </Modal>
      <Modal visible={!!busy} transparent><View style={st.sheetWrap}><View style={st.sheet}><ActivityIndicator color={C.acc} /><Text style={[T.b, { textAlign: 'center', marginTop: 10 }]}>{busy}</Text></View></View></Modal>
    </View>
  );
}

/** Neutral status line for one removed item. */
function rowLabel(r: Stats.RemovalRec, now: number) {
  const t = Stats.trashState(r, now);
  if (r.mode === 'delete') return 'Deleted';
  if (t === 'freed') return 'Trash emptied';
  if (t === 'freed-estimate') return 'Trash likely emptied (not checked)';
  return `In trash · empties ~${L.fmtShortDay(Math.max(now, Stats.emptiesAt(r)))}`;
}
function RemovedScreen(p: { S: Store.Saved; onBack: () => void; onRestored: (ids: string[]) => void }) {
  const now = Date.now();
  const list = Object.values(p.S.removed).filter(r => !r.restored).sort((a, b) => b.at - a.at);
  const trashed = list.filter(r => Stats.trashState(r, now) === 'in-trash');
  const [msg, setMsg] = useState<string | null>(null);
  const restore = async (rs: Store.Removed[]) => {
    if (!native || !rs.length) return; let ok: string[] = [];
    for (const b of L.chunk(rs, BATCH)) { let allowed = false; try { allowed = await native.requestSystemAction(b.map(r => r.uri), 'restore'); } catch (e: any) { setMsg(String(e?.message || e)); break; }
      if (!allowed) break; let st: Trash.Status[] = []; try { st = await native.mediaStatus(b.map(r => r.uri)); } catch {}
      const back = Trash.putBack(b.map(r => r.uri), st); ok = ok.concat(b.filter(r => back.has(r.uri)).map(r => r.id)); }
    if (ok.length) p.onRestored(ok); setMsg(ok.length ? `${ok.length} put back on your phone. They’re undecided again.` : 'Nothing was put back.');
  };
  return (
    <View style={{ flex: 1 }}>
    <TopBar S={p.S} left={<><Back onPress={p.onBack} /><Stat label="Removed" value={String(list.length)} /></>} />
    <Heading title="Removed with Swipe Clean" />
    <ScrollView contentContainerStyle={[st.pad, { paddingTop: 0 }]}>
      <Text style={[T.m, { marginVertical: 8 }]}>Items moved to trash can be put back for about 30 days, until Android empties the trash. Permanently deleted items can’t.</Text>
      {msg ? <Card><Text style={T.b}>{msg}</Text></Card> : null}
      {trashed.length ? <Btn title={`Put back all ${trashed.length} from trash…`} onPress={() => restore(trashed)} /> : null}
      {list.map(r => (
        <View key={r.id} style={st.deck}><View style={{ flex: 1 }}><Text style={T.b} numberOfLines={1}>{r.filename}</Text><Text style={T.s}>{rowLabel(r, now)} · {L.fmtBytes(r.bytes)} · {L.fmtShortDay(r.at)}</Text></View>
          {Stats.trashState(r, now) === 'in-trash' ? <Pressable onPress={() => restore([r])} style={st.chip}><Text style={T.m}>Put back</Text></Pressable> : null}</View>))}
    </ScrollView>
    </View>
  );
}

/** decidedAt bookkeeping: when the current decision for an item was made (removed when it's undecided again). */
function stamp(m: Record<string, number> | undefined, id: string, d: L.Decision | null, now = Date.now()) {
  const o = { ...(m || {}) }; if (d) o[id] = now; else delete o[id]; return o;
}
/** Export / import of app data as one local JSON file through Android's own file picker. Never touches photos. */
function TransferScreen(p: { S: Store.Saved; commit: (f: (s: Store.Saved) => Store.Saved) => void; say: (m: string, ms?: number) => void; onBack: () => void }) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const [pending, setPending] = useState<{ file: Transfer.ExportFile; summary: Transfer.ImportSummary } | null>(null);
  const counts = useMemo(() => { const v = Object.values(p.S.decisions); return { n: v.length, days: Object.keys(p.S.days).length, removed: Object.keys(p.S.removed).length }; }, [p.S]);
  const doExport = async () => {
    if (!native) return; setBusy(true); setMsg(null);
    try { const name = Transfer.exportName(L.dayKey(Date.now())); const u = await native.saveDocument(name, Transfer.exportText(p.S, VERSION_NAME));
      setMsg(u ? `Saved ${name}. Open Swipe Clean on the other copy and choose Import.` : 'Export cancelled. Nothing was saved.'); }
    catch (e: any) { setMsg('Couldn’t save the file: ' + (e?.message || e)); }
    setBusy(false);
  };
  const doPick = async () => {
    if (!native) return; setBusy(true); setMsg(null); setPending(null);
    try { const text = await native.openDocument(Transfer.MAX_IMPORT_BYTES);
      if (text === null) setMsg('Import cancelled. Nothing changed.');
      else { const r = Transfer.parseImport(text); if (!r.ok) setMsg('That file can’t be imported: ' + r.error + '. Nothing changed.');
        else setPending({ file: r.file, summary: Transfer.mergeImport(p.S, r.file).summary }); } }
    catch (e: any) { setMsg(e?.code === 'TOO_BIG' ? 'That file is too big to be a Swipe Clean export. Nothing changed.' : 'Couldn’t read the file. Nothing changed.'); }
    setBusy(false);
  };
  const apply = () => { if (!pending) return; const f = pending.file;
    p.commit(s => ({ ...s, ...Transfer.mergeImport(s, f).data })); setPending(null); setMsg('Imported. Your choices and stats from the file are added to this phone.'); };
  const sm = pending?.summary;
  return (
    <View style={{ flex: 1 }}>
    <TopBar S={p.S} left={<><Back onPress={p.onBack} /><Stat label="Choices" value={String(counts.n)} /></>} />
    <Heading title="Move your data" sub="One file on this phone. No account, no internet." />
    <ScrollView contentContainerStyle={[st.pad, { paddingTop: 0 }]}>
      {msg ? <Card><Text style={T.b} testID="transfer-msg">{msg}</Text></Card> : null}
      {sm ? <Card><Text style={[T.b, { fontWeight: '700' }]}>Import this file?</Text>
        <Text style={T.b}>From Swipe Clean v{sm.appVersion}, saved {L.fmtDay(sm.exportedAt)}</Text>
        <Text style={T.s}>{sm.decisions} choices ({sm.keep} keep · {sm.remove} remove · {sm.later} decide later)</Text>
        <Text style={T.s}>{sm.newDecisions} new here{sm.changedDecisions ? ` · ${sm.changedDecisions} updated where the file’s choice is newer` : ''}</Text>
        <Text style={T.s}>{sm.days} days of stats · {sm.removed} removal records ({sm.newRemoved} new here)</Text>
        <Text style={[T.s, { marginTop: 6 }]}>This adds to what’s already here. Days you used both apps keep the larger numbers, so importing the same file again won’t count anything twice. Photos and videos aren’t touched.</Text>
        <Btn kind="pri" title="Import" onPress={apply} testID="transfer-apply" />
        <Btn kind="ghost" title="Cancel" onPress={() => { setPending(null); setMsg('Import cancelled. Nothing changed.'); }} /></Card> : null}
      <Card><Text style={T.b}>Export</Text>
        <Text style={T.s}>Saves your {counts.n} choices, {counts.days} days of stats, {counts.removed} removal records and settings as one file, wherever you pick (for example Downloads). Nothing is uploaded.</Text>
        <Btn title={busy ? 'Working…' : 'Export to a file…'} disabled={busy} onPress={doExport} testID="transfer-export" /></Card>
      <Card><Text style={T.b}>Import</Text>
        <Text style={T.s}>Pick a file exported by Swipe Clean. You’ll see what’s in it before anything changes.</Text>
        <Btn kind="ghost" title={busy ? 'Working…' : 'Choose a file…'} disabled={busy} onPress={doPick} testID="transfer-import" /></Card>
      <Text style={[T.s, { marginVertical: 8 }]}>The file holds your choices and stats, not photos. Keep it somewhere private.</Text>
    </ScrollView>
    </View>
  );
}

/** Download button for an update: the app fetches the file itself, checks its SHA-256, and only then opens Android's installer. */
function UpdateBtn(p: { u: UpdateInfo; title: string; say: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  if (!isInstallable(p.u)) return <Text style={T.s}>{UPDATE_MSG.unverified}</Text>;
  return <Btn title={busy ? 'Downloading and verifying…' : p.title} kind="pri" disabled={busy} onPress={async () => {
    setBusy(true);
    try { p.say((await downloadAndInstall(p.u)).message); } finally { setBusy(false); }
  }} />;
}
function SettingsScreen(p: { S: Store.Saved; onTransfer: () => void; update: UpdateInfo | null; setUpdate: (u: UpdateInfo | null) => void; onBack: () => void; commit: (f: (s: Store.Saved) => Store.Saved) => void; say: (m: string) => void; onClear: () => void }) {
  const s = p.S.settings; const set = (patch: Partial<Store.Settings>) => p.commit(x => ({ ...x, settings: { ...x.settings, ...patch } }));
  const [checking, setChecking] = useState(false);
  const applyReminder = async (on: boolean, h = s.remHour, m = s.remMin, g = s.goalMin) => {
    try { const ok = await setReminder(on, h, m, g); if (!ok) { p.say('Notifications are blocked for Swipe Clean in Android settings.'); set({ reminder: false }); return; } set({ reminder: on, remHour: h, remMin: m }); }
    catch (e: any) { p.say('Couldn’t set the reminder: ' + (e?.message || e)); }
  };
  const Opt = ({ v, cur, on, label }: { v: number; cur: number; on: (v: number) => void; label: string }) => (
    <Pressable onPress={() => on(v)} style={[st.chip, cur === v && { backgroundColor: C.acc }]}><Text style={[T.m, cur === v && { color: C.onAcc, fontWeight: '700' }]}>{label}</Text></Pressable>);
  const hh = (s.remHour % 12 || 12) + ':' + String(s.remMin).padStart(2, '0') + (s.remHour >= 12 ? ' PM' : ' AM');
  return (
    <View style={{ flex: 1 }}>
    <TopBar S={p.S} left={<><Back onPress={p.onBack} /><Stat label="Goal" value={`${s.goalMin} min`} /></>} right={<Stat label="Version" value={VERSION_NAME} align="right" />} />
    <Heading title="Settings" />
    <ScrollView contentContainerStyle={[st.pad, { paddingTop: 0 }]}>
      <Card><Text style={T.b}>Daily goal</Text><View style={[st.row, { flexWrap: 'wrap', marginTop: 6 }]}>{[5, 10, 15, 20, 30].map(v => <Opt key={v} v={v} cur={s.goalMin} on={v => { set({ goalMin: v }); if (s.reminder) applyReminder(true, s.remHour, s.remMin, v); }} label={v + ' min'} />)}</View>
        <Text style={[T.s, { marginTop: 6 }]}>Counts active sorting time. Breaks longer than a minute don’t count.</Text></Card>
      <Card><View style={st.row}><Text style={[T.b, { flex: 1 }]}>Daily reminder</Text><Switch value={s.reminder} onValueChange={v => applyReminder(v)} /></View>
        <Text style={T.s}>Off by default. A quiet notification scheduled on this phone. No server.</Text>
        <View style={[st.row, { marginTop: 8 }]}><Text style={[T.b, { flex: 1 }]}>Time: {hh}</Text>
          <Pressable style={st.chip} onPress={() => applyReminder(s.reminder, (s.remHour + 23) % 24, s.remMin)}><Text style={T.b}>− h</Text></Pressable>
          <Pressable style={st.chip} onPress={() => applyReminder(s.reminder, (s.remHour + 1) % 24, s.remMin)}><Text style={T.b}>+ h</Text></Pressable>
          <Pressable style={st.chip} onPress={() => applyReminder(s.reminder, s.remHour, (s.remMin + 15) % 60)}><Text style={T.b}>+15m</Text></Pressable></View></Card>
      <Card><Text style={T.b}>Appearance</Text>
        <View style={[st.row, { flexWrap: 'wrap', marginTop: 6 }]}>{([['dark', 'Dark'], ['light', 'Light'], ['system', 'Match my phone']] as const).map(([v, label]) =>
          <Pressable key={v} testID={'theme-' + v} accessibilityRole="radio" accessibilityState={{ selected: s.theme === v }} onPress={() => set({ theme: v })} style={[st.chip, { marginLeft: 0, marginRight: 6 }, s.theme === v && { backgroundColor: C.acc }]}>
            <Text style={[T.m, s.theme === v && { color: C.onAcc, fontWeight: '700' }]}>{label}</Text></Pressable>)}</View>
        <Text style={T.s}>Dark is the default. Light uses a warm cream background. Photos and videos always open on a dark background.</Text></Card>
      <Card><Text style={T.b}>Lil Guy</Text>
        <Text style={T.s}>Lil is the little buddy at the top of the screen. Lil is cheering you on and is just as happy whatever you pick. Give guy a tap to say hi.</Text>
        <View style={[st.row, { marginTop: 6 }]}><Text style={[T.b, { flex: 1 }]}>Show Lil</Text><Switch testID="lil-on" value={s.lilOn} onValueChange={v => set({ lilOn: v })} /></View>
        <View style={st.row}><Text style={[T.b, { flex: 1 }]}>Calm mode</Text><Switch testID="lil-calm" value={s.lilCalm} disabled={!s.lilOn} onValueChange={v => set({ lilCalm: v })} /></View>
        <Text style={T.s}>Calm mode keeps guy still, apart from tiny reactions. If Android’s “Remove animations” is on, Lil stays still anyway.</Text></Card>
      <Card><View style={st.row}><Text style={[T.b, { flex: 1 }]}>Show days-in-a-row</Text><Switch value={s.showStreak} onValueChange={v => set({ showStreak: v })} /></View>
        <Text style={T.s}>Optional. It only counts up. Missing a day is fine and nothing is lost.</Text></Card>
      <Card><Text style={T.b}>“Recent” caution</Text><Text style={T.s}>Shows a note on items newer than this, since Google Photos may not have backed them up yet. It’s only a date check. The app can’t see backup status.</Text>
        <View style={[st.row, { flexWrap: 'wrap', marginTop: 6 }]}>{[0, 7, 14, 30, 60].map(v => <Opt key={v} v={v} cur={s.cautionDays} on={v => set({ cautionDays: v })} label={v ? v + ' days' : 'Off'} />)}</View></Card>
      <Card><Text style={T.b}>App version {VERSION_NAME}</Text>
        <Btn title={checking ? 'Checking…' : 'Check for updates'} disabled={checking} onPress={async () => { setChecking(true); try { const u = await fetchLatest(true); if (isNewer(u)) { p.setUpdate(u); p.say(isInstallable(u) ? 'Version ' + u!.versionName + ' is available.' : 'Version ' + u!.versionName + ' is available, but it couldn’t be verified, so it can’t be installed from here. Try again later.'); } else p.say('You have the latest version.'); } catch { p.say('Couldn’t check right now. Are you online?'); } setChecking(false); }} />
        {p.update ? <UpdateBtn u={p.update} title={'Download ' + p.update.versionName} say={p.say} /> : null}</Card>
      <Card><Text style={T.b}>Move your data</Text>
        <Text style={T.s}>Save your choices and stats to a file, or add them from a file saved by another copy of Swipe Clean. Only app data, never photos.</Text>
        <Btn title="Export or import…" onPress={p.onTransfer} testID="open-transfer" /></Card>
      <Btn kind="danger" title="Clear my data on this phone" onPress={() => Alert.alert('Clear your data?', 'This forgets your keep/remove choices, pile, history and stats. Your photos and videos are not touched.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Clear', style: 'destructive', onPress: p.onClear }])} />
    </ScrollView>
    </View>
  );
}
function About({ S, onBack }: { S: Store.Saved; onBack: () => void }) {
  return (
    <View style={{ flex: 1 }}>
    <TopBar S={S} left={<Back onPress={onBack} />} right={<Stat label="Version" value={VERSION_NAME} align="right" />} />
    <Heading title="About & privacy" />
    <ScrollView contentContainerStyle={[st.pad, { paddingTop: 0 }]}>
      <Card><Text style={T.b}><Text style={{ fontWeight: '700' }}>You decide everything.</Text> Every photo and video starts undecided. The app never suggests, flags or pre-selects anything. Decks are just different ways to sort and group.</Text></Card>
      <Card><Text style={T.b}><Text style={{ fontWeight: '700' }}>Nothing leaves your phone.</Text> Photos and videos are read from the phone itself and never uploaded. ⇪ Share opens Android’s share sheet for one item, and it goes only where you send it. The only internet use is {UPDATE_CHECK_LONG}, to tell you when there’s an update, and the update file itself if you tap Download. It sends nothing about you or your photos, and needs no account.</Text></Card>
      <Card><Text style={T.b}><Text style={{ fontWeight: '700' }}>Removing is always your call.</Text> The app can only ask Android to remove items. Android shows its own confirmation, and nothing happens unless you tap Allow. “Move to trash” can be undone for about 30 days.</Text></Card>
      <BackupNotice />
      <Card><Text style={T.b}><Text style={{ fontWeight: '700' }}>Swipe Clean v{VERSION_NAME}</Text> by JC AiPPs. {UPDATE_SOURCE_LABEL}</Text></Card>
      <Card><Text style={T.b}><Text style={{ fontWeight: '700' }}>What’s saved:</Text> your keep/remove choices, the pile, removal history and daily stats, only on this phone. “Clear my data” in Settings erases them, and so does uninstalling the app.</Text></Card>
    </ScrollView>
    </View>
  );
}

/** Screen styles, rebuilt when the theme changes. */
const mkSt = () => StyleSheet.create({
  fill: { flex: 1, backgroundColor: C.bg },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 10 },
  statLabel: { color: C.dim, fontSize: 13, letterSpacing: 0.2 }, statValue: { color: C.ink, fontSize: 21, fontWeight: '700', lineHeight: 25 },
  under: { color: C.dim, fontSize: 12, textAlign: 'center', paddingHorizontal: 14, paddingTop: 6 }, pad: { padding: 16, paddingBottom: 40 }, row: { flexDirection: 'row', alignItems: 'center' },
  chip: { backgroundColor: C.card2, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, marginLeft: 6, marginVertical: 3 },
  deck: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 14, padding: 14, marginVertical: 4 },
  round: { width: 68, height: 68, borderRadius: 34, borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card },
  toast: { position: 'absolute', bottom: 30, left: 20, right: 20, backgroundColor: C.card2, padding: 12, borderRadius: 14, alignItems: 'center' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 14, backgroundColor: C.footerBg },
  sheetWrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: C.scrim },
  arrow: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.softBg, alignItems: 'center', justifyContent: 'center' },
  seg: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: C.softBg, marginHorizontal: 3 }, segOn: { backgroundColor: C.acc }, segTxt: { color: C.onAcc, fontWeight: '700' },
  yearRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.rowBg, borderRadius: 14, padding: 10, marginTop: 8 },
  mini: { width: 44, height: 44, borderRadius: 8, marginRight: 4 },
  cmpBtn: { flex: 1, paddingVertical: 7, borderRadius: 10, backgroundColor: C.card2, alignItems: 'center', marginHorizontal: 2 },
  sheet: { backgroundColor: C.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, maxHeight: '90%' },
});
let st = mkSt();
onTheme(() => { st = mkSt(); });
