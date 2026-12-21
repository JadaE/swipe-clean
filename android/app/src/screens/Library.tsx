import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, Pressable, FlatList, AppState, Alert, ActivityIndicator, Modal } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { C, G } from '../theme';
import { Ring, Btn, Card, T, Thumb, Bar } from '../ui';
import * as L from '../logic';
import * as Store from '../store';
import { native } from '../media';
import * as Stats from '../stats';
import * as Trash from '../trash';
import { TopBar, Stat, Back, Heading, GradCard, BackupNotice } from './common';
const BATCH = 250;
import { st } from './styles';
// Moved out of App.tsx unchanged (JC-413 item 6: split App.tsx into screen modules).
export function StatsScreen(p: { S: Store.Saved; storage: { total: number; free: number } | null; say: (m: string, ms?: number) => void; untracked: number; onOpen: () => void; onBack: () => void }) {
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
export function PileScreen(p: { pile: L.Media[]; bytes: number; S: Store.Saved; onBack: () => void; onUndo: () => void; onKeep: (id: string) => void; onRemoved: (list: L.Media[], mode: 'trash' | 'delete', st: Trash.Status[]) => void; onSnaps: (s: Stats.StorageSnap[]) => void }) {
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
export function RemovedScreen(p: { S: Store.Saved; onBack: () => void; onRestored: (ids: string[]) => void }) {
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

