import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, Pressable, FlatList, AppState, Alert, ActivityIndicator, Modal } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { C, G } from '../theme';
import { Ring, Btn, Card, T, Thumb, Bar } from '../ui';
import * as L from '../logic';
import * as Store from '../store';
import * as Stats from '../stats';
import * as Cal from '../calendar';
import { Access } from '../media';
import { openDownload, UpdateInfo } from '../update';
import { VERSION_NAME } from '../version';
import Svg, { Path } from 'react-native-svg';
import { Screen, TopBar, GradCard } from './common';
import { CalIcon } from './Browse';
import { st } from './styles';
// Moved out of App.tsx unchanged (JC-413 item 6: split App.tsx into screen modules).
export type HomeUi = { otdOffset: number; otdWeek: boolean; moreOpen: boolean };
export function Home(p: { getDecks: () => L.Deck[]; ui: HomeUi;
  S: Store.Saved; live: L.Media[]; byId: Map<string, L.Media>; today: L.DayLog; storage: { total: number; free: number } | null; trash: { supported: boolean; bytes: number; count: number } | null;
  totals: { trash: number; delete: number; label: string }; pile: L.Media[]; pileBytes: number; sortedCount: number; access: Access; loading: boolean; update: UpdateInfo | null; go: (s: Screen) => void; onMoreAccess: () => void }) {
  const { S, today } = p;
  // UI-only state lives here, so changing the On-this-day date or opening "More ways to sort" re-renders Home only.
  const [otdOffset, setOtdOffsetState] = useState(p.ui.otdOffset); const [otdWeek, setOtdWeekState] = useState(p.ui.otdWeek); const [moreOpen, setMoreOpenState] = useState(p.ui.moreOpen);
  const setOtdOffset = (n: number) => { p.ui.otdOffset = n; setOtdOffsetState(n); };
  const setOtdWeek = (b: boolean) => { p.ui.otdWeek = b; setOtdWeekState(b); };
  const setMoreOpen = (b: boolean) => { p.ui.moreOpen = b; setMoreOpenState(b); };
  const otd = { offset: otdOffset, setOffset: setOtdOffset, week: otdWeek, setWeek: setOtdWeek };
  const decks = useMemo(() => (moreOpen ? p.getDecks() : []), [moreOpen, p.getDecks]);
  const goalMs = Cal.goalMs(S.settings.goalMin), streak = L.streak(S.days), monthDays = L.daysThisMonth(S.days);
  // Home Calendar row: recompute this month's goal-day count only when the saved days, the goal or the month change.
  const nowYm = Cal.ymOf(Date.now()), calMonth = nowYm.y * 12 + nowYm.m;
  const calGoalDays = useMemo(() => Cal.monthSummary(Cal.ymOf(Date.now()), S.days, S.settings.goalMin).goalDays, [S.days, S.settings.goalMin, calMonth]);
  const pct = p.live.length ? p.live.filter(m => L.isFinal(S.decisions[m.id])).length / p.live.length : 0;
  const date = new Date(); date.setHours(12, 0, 0, 0); date.setDate(date.getDate() + otd.offset);
  const groups = L.onThisDayGroups(p.live, date, otd.week ? 3 : 0);
  const allOtd = groups.flatMap(g => g.items);
  const dayTitle = otd.week ? `The week around ${L.fmtShortDay(date.getTime())}` : (otd.offset === 0 ? 'Today, ' : '') + L.fmtShortDay(date.getTime());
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
      {p.update ? <Card style={{ borderColor: C.acc, borderWidth: 1 }}><Text style={T.b}>Version {p.update.versionName} is available.</Text><Btn title="Download update" kind="pri" onPress={() => openDownload(p.update!)} /></Card> : null}
      {p.access === 'partial' ? <Card><Text style={T.b}>You’ve given access to some photos and videos only.</Text><Btn title="Choose more" onPress={p.onMoreAccess} /></Card> : null}

      {/* HOME DECK: On this day */}
      <GradCard colors={G.hero}>
        <Text style={[T.s, { color: C.heroInk, letterSpacing: 1 }]}>ON THIS DAY</Text>
        <View style={[st.row, { marginTop: 4 }]}>
          <Pressable testID="otd-prev" onPress={() => otd.setOffset(otd.offset - (otd.week ? 7 : 1))} style={st.arrow}><Text style={T.h2}>‹</Text></Pressable>
          <View style={{ flex: 1, alignItems: 'center' }}><Text style={[T.h2, { fontSize: 21 }]}>{dayTitle}</Text>
            <Text style={[T.s, { color: C.heroInk }]}>{allOtd.length ? `${allOtd.length} from ${groups.length} earlier year${groups.length > 1 ? 's' : ''}` : 'Nothing from earlier years'}</Text></View>
          <Pressable testID="otd-next" onPress={() => otd.setOffset(otd.offset + (otd.week ? 7 : 1))} style={st.arrow}><Text style={T.h2}>›</Text></Pressable>
        </View>
        <View style={[st.row, { justifyContent: 'center', marginTop: 8 }]}>
          <Pressable onPress={() => otd.setWeek(false)} style={[st.seg, !otd.week && st.segOn]}><Text style={[T.m, !otd.week && st.segTxt]}>This day</Text></Pressable>
          <Pressable onPress={() => otd.setWeek(true)} style={[st.seg, otd.week && st.segOn]}><Text style={[T.m, otd.week && st.segTxt]}>This week</Text></Pressable>
          {otd.offset !== 0 ? <Pressable onPress={() => otd.setOffset(0)} style={st.seg}><Text style={T.m}>Back to today</Text></Pressable> : null}
        </View>
        {groups.map(g => { const left = g.items.filter(m => !S.decisions[m.id]).length; return (
          <Pressable key={g.year} testID={'otd-year-' + g.year} onPress={() => p.go({ name: 'swipe', deck: mkDeck('otd:' + g.year, `${g.year} · ${dayTitle}`, g.items) })} style={st.yearRow}>
            <View style={{ width: 74 }}><Text style={[T.h2, { fontSize: 18 }]}>{g.year}</Text><Text style={T.s}>{g.ago} yr ago</Text></View>
            <View style={[st.row, { flex: 1 }]}>{g.items.slice(0, 4).map(m => <Thumb key={m.id} uri={m.uri} size={200} style={st.mini} badge={m.type === 'VIDEO' ? '▶' : undefined} />)}</View>
            <View style={{ alignItems: 'flex-end' }}><Text style={T.b}>{left ? `${left} left` : '✓'}</Text><Text style={T.s}>{g.items.length} items</Text></View>
          </Pressable>); })}
        {allOtd.length ? <Btn kind="pri" testID="otd-all" title={`Sort all ${allOtd.filter(m => !S.decisions[m.id]).length} from ${otd.week ? 'this week' : 'this day'}`} onPress={() => p.go({ name: 'swipe', deck: mkDeck('otd:all', dayTitle, allOtd) })} style={{ marginTop: 10 }} /> : null}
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
      <Pressable onPress={() => setMoreOpen(!moreOpen)} testID="more-decks"><Text style={[T.m, { marginTop: 14, textTransform: 'uppercase', letterSpacing: 1 }]}>More ways to sort {moreOpen ? '▾' : '▸'}</Text></Pressable>
      {moreOpen ? sections.map(([title, g]) => { const ds = decks.filter(d => d.group === g && d.id !== 'otd'); if (!ds.length) return null; return (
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

