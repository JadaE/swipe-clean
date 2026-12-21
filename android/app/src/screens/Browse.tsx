import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, Pressable, FlatList, AppState, Alert } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { C, G } from '../theme';
import { Ring, Btn, Card, T, Thumb, Bar } from '../ui';
import * as L from '../logic';
import * as Store from '../store';
import { Screen, TopBar, Stat, Back, Heading } from './common';
import { st } from './styles';
// Moved out of App.tsx unchanged (JC-413 item 6: split App.tsx into screen modules).
export function MonthsScreen(p: { live: L.Media[]; S: Store.Saved; commit: (f: (s: Store.Saved) => Store.Saved) => void; go: (s: Screen) => void; onBack: () => void }) {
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
export function CompareScreen(p: { live: L.Media[]; S: Store.Saved; onDecide: (id: string, d: L.Decision) => void; onUndo: () => void; onBack: () => void }) {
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


import Svg, { Path } from 'react-native-svg';
import * as Stats from '../stats';
import * as Cal from '../calendar';
// Moved out of App.tsx unchanged (JC-413 item 6: split App.tsx into screen modules).
/** Small calendar glyph (drawn, so it looks the same on every phone and in both themes). */
export function CalIcon({ size = 22, color }: { size?: number; color: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M4 6.5h16v13H4z" /><Path d="M4 10.5h16" /><Path d="M8 3.5v4M16 3.5v4" /><Path d="M8.5 14.5h1M12 14.5h1M15.5 14.5h1" /></Svg>;
}
/** Calendar of goal days (read-only). Goal day = active sorting time reached the daily goal (Settings), the same test as the goal message. */
export function CalendarScreen(p: { S: Store.Saved; onBack: () => void }) {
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

