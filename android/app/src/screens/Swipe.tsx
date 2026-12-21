import React, { useRef } from 'react';
import { View, Text, Pressable, Alert, AccessibilityInfo } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { C, G } from '../theme';
import { Btn, T, Bar } from '../ui';
import { SwipeCard, CardHandle, itemName } from '../SwipeCard';
import * as L from '../logic';
import * as Store from '../store';
import { shareItem } from '../media';
import { TopBar, Stat, Back } from './common';
import { st } from './styles';
// Moved out of App.tsx unchanged (JC-413 item 6: split App.tsx into screen modules).
export function SwipeScreen(p: { deck?: L.Deck; S: Store.Saved; byId: Map<string, L.Media>; today: L.DayLog; onDecide: (id: string, d: L.Decision) => void; onUndo: () => void; onBack: () => void; onPile: () => void; pileCount: number; onSound: (on: boolean) => void }) {
  const ref = useRef<CardHandle>(null);
  if (!p.deck) return <View style={st.pad}><Btn title="‹ Back" onPress={p.onBack} /></View>;
  const q = L.queueFor(p.deck, p.S.decisions, p.S.front).filter(id => p.byId.has(id));
  const stats = L.deckStats(p.deck, p.byId, p.S.decisions);
  const done = stats.total - stats.left;
  const [a, b] = [p.byId.get(q[0]), p.byId.get(q[1])];
  // Screen readers hear what was chosen. Neutral wording: it only repeats her own choice.
  const announce = (d: L.Decision, m: L.Media) => { try { AccessibilityInfo.announceForAccessibility(`${d === 'keep' ? 'Kept' : d === 'remove' ? 'Added to Remove pile' : 'Decide later'}: ${itemName(m)}`); } catch {} };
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
        {a ? <SwipeCard key={a.id} ref={ref} item={a} top allowLater={!p.deck.laterDeck} soundOn={p.S.settings.soundOn} onSound={p.onSound} recent={L.isRecent(a, p.S.settings.cautionDays)} label={p.deck.labels?.[a.id]} onDecide={d => { announce(d, a); p.onDecide(a.id, d); }} /> : null}
      </View>
      <View style={[st.row, { justifyContent: 'center', paddingBottom: 4 }]}>
        <Pressable testID="btn-remove" accessibilityLabel={a ? `Add to Remove pile: ${itemName(a)}` : "Add to Remove pile"} accessibilityRole="button" disabled={!a} onPress={() => ref.current?.fling('remove')} style={[st.round, { borderColor: C.remove, backgroundColor: C.removeBg }]}><Text style={{ color: C.remove, fontSize: 26 }}>✕</Text></Pressable>
        <View style={{ alignItems: 'center', marginHorizontal: 14 }}>
          <Pressable testID="btn-later" accessibilityLabel={a ? `Decide later: ${itemName(a)}` : "Decide later"} accessibilityRole="button" disabled={!a || p.deck.laterDeck} onPress={() => ref.current?.fling('later')} style={[st.round, { width: 50, height: 50, borderColor: C.later, backgroundColor: C.laterBg, opacity: p.deck.laterDeck ? 0.3 : 1 }]}><Text style={{ color: C.later, fontSize: 16 }}>⏱</Text></Pressable>
          <View style={[st.row, { marginTop: 6 }]}>
            <Pressable testID="btn-undo" accessibilityLabel="Undo" accessibilityRole="button" onPress={p.onUndo} style={[st.round, { width: 42, height: 42, borderColor: C.line }]}><Text style={{ color: C.mut, fontSize: 18 }}>↶</Text></Pressable>
            {/* Share: opens Android's share sheet for the current item only. Not a decision; the card stays put. */}
            <Pressable testID="btn-share" accessibilityLabel={a ? `Share this item: ${itemName(a)}` : "Share this item"} accessibilityRole="button" disabled={!a} hitSlop={4}
              onPress={() => { if (a) shareItem(a).catch(e => Alert.alert('Couldn’t share', String(e?.message || e))); }}
              style={[st.round, { width: 42, height: 42, borderColor: C.teal, backgroundColor: C.shareBg, marginLeft: 8, opacity: a ? 1 : 0.3 }]}><Text style={{ color: C.teal, fontSize: 17 }}>⇪</Text></Pressable>
          </View>
        </View>
        <Pressable testID="btn-keep" accessibilityLabel={a ? `Keep on phone: ${itemName(a)}` : "Keep on phone"} accessibilityRole="button" disabled={!a} onPress={() => ref.current?.fling('keep')} style={[st.round, { borderColor: C.keep, backgroundColor: C.keepBg }]}><Text style={{ color: C.keep, fontSize: 26 }}>♥</Text></Pressable>
      </View>
      <Text style={[T.s, { textAlign: 'center', marginBottom: 6 }]}>← Remove pile · ⏱ Decide later · ⇪ Share · Keep on phone →</Text>
    </LinearGradient>
  );
}

