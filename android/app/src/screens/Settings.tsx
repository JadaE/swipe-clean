import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, Pressable, FlatList, AppState, Alert } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { C, G } from '../theme';
import { Ring, Btn, Card, T, Thumb, Bar } from '../ui';
import * as L from '../logic';
import * as Store from '../store';
import { Switch } from 'react-native';
import { native } from '../media';
import * as Transfer from '../transfer';
import { fetchLatest, isNewer, openDownload, UpdateInfo } from '../update';
import { setReminder } from '../reminder';
import { VERSION_NAME } from '../version';
import { UPDATE_SOURCE_LABEL, UPDATE_CHECK_LONG } from '../channel';
import { TopBar, Stat, Back, Heading, BackupNotice } from './common';
import { st } from './styles';
// Moved out of App.tsx unchanged (JC-413 item 6: split App.tsx into screen modules).
/** decidedAt bookkeeping: when the current decision for an item was made (removed when it's undecided again). */
export function stamp(m: Record<string, number> | undefined, id: string, d: L.Decision | null, now = Date.now()) {
  const o = { ...(m || {}) }; if (d) o[id] = now; else delete o[id]; return o;
}
/** Export / import of app data as one local JSON file through Android's own file picker. Never touches photos. */
export function TransferScreen(p: { S: Store.Saved; commit: (f: (s: Store.Saved) => Store.Saved) => void; say: (m: string, ms?: number) => void; onBack: () => void }) {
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

export function SettingsScreen(p: { S: Store.Saved; onTransfer: () => void; update: UpdateInfo | null; setUpdate: (u: UpdateInfo | null) => void; onBack: () => void; commit: (f: (s: Store.Saved) => Store.Saved) => void; say: (m: string) => void; onClear: () => void }) {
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
        <Btn title={checking ? 'Checking…' : 'Check for updates'} disabled={checking} onPress={async () => { setChecking(true); try { const u = await fetchLatest(true); if (isNewer(u)) { p.setUpdate(u); p.say('Version ' + u!.versionName + ' is available.'); } else p.say('You have the latest version.'); } catch { p.say('Couldn’t check right now. Are you online?'); } setChecking(false); }} />
        {p.update ? <Btn kind="pri" title={'Download ' + p.update.versionName} onPress={() => openDownload(p.update!)} /> : null}</Card>
      <Card><Text style={T.b}>Move your data</Text>
        <Text style={T.s}>Save your choices and stats to a file, or add them from a file saved by another copy of Swipe Clean. Only app data, never photos.</Text>
        <Btn title="Export or import…" onPress={p.onTransfer} testID="open-transfer" /></Card>
      <Btn kind="danger" title="Clear my data on this phone" onPress={() => Alert.alert('Clear your data?', 'This forgets your keep/remove choices, pile, history and stats. Your photos and videos are not touched.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Clear', style: 'destructive', onPress: p.onClear }])} />
    </ScrollView>
    </View>
  );
}
export function About({ S, onBack }: { S: Store.Saved; onBack: () => void }) {
  return (
    <View style={{ flex: 1 }}>
    <TopBar S={S} left={<Back onPress={onBack} />} right={<Stat label="Version" value={VERSION_NAME} align="right" />} />
    <Heading title="About & privacy" />
    <ScrollView contentContainerStyle={[st.pad, { paddingTop: 0 }]}>
      <Card><Text style={T.b}><Text style={{ fontWeight: '700' }}>You decide everything.</Text> Every photo and video starts undecided. The app never suggests, flags or pre-selects anything. Decks are just different ways to sort and group.</Text></Card>
      <Card><Text style={T.b}><Text style={{ fontWeight: '700' }}>Nothing leaves your phone.</Text> Photos and videos are read from the phone itself and never uploaded. ⇪ Share opens Android’s share sheet for one item, and it goes only where you send it. The only internet use is {UPDATE_CHECK_LONG}, to tell you when there’s an update. It sends nothing about you or your photos, and needs no account.</Text></Card>
      <Card><Text style={T.b}><Text style={{ fontWeight: '700' }}>Removing is always your call.</Text> The app can only ask Android to remove items. Android shows its own confirmation, and nothing happens unless you tap Allow. “Move to trash” can be undone for about 30 days.</Text></Card>
      <BackupNotice />
      <Card><Text style={T.b}><Text style={{ fontWeight: '700' }}>Swipe Clean v{VERSION_NAME}</Text> by JC AiPPs. {UPDATE_SOURCE_LABEL}</Text></Card>
      <Card><Text style={T.b}><Text style={{ fontWeight: '700' }}>What’s saved:</Text> your keep/remove choices, the pile, removal history and daily stats, only on this phone. “Clear my data” in Settings erases them, and so does uninstalling the app.</Text></Card>
    </ScrollView>
    </View>
  );
}

