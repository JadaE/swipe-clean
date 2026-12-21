import React, { useState } from 'react';
import { View, Text, ScrollView, Pressable, useWindowDimensions, Linking } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { C, G, themeName } from '../theme';
import { Btn, Card, T } from '../ui';
import * as L from '../logic';
import * as Store from '../store';
import { Mascot } from '../Mascot';
import { UPDATE_CHECK_SHORT } from '../channel';
import { st } from './styles';
// Moved out of App.tsx unchanged (JC-413 item 6: split App.tsx into screen modules).
export type Screen = { name: 'welcome' } | { name: 'access' } | { name: 'home' } | { name: 'swipe'; deck: L.Deck } | { name: 'months' } | { name: 'compare' } | { name: 'pile' } | { name: 'removed' } | { name: 'settings' } | { name: 'about' } | { name: 'stats' } | { name: 'calendar' } | { name: 'transfer' };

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
export function TopBar({ S, left, right, style }: { S: Store.Saved; left?: React.ReactNode; right?: React.ReactNode; style?: any }) {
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
export function Stat({ label, value, align = 'left', testID }: { label: string; value: string; align?: 'left' | 'right'; testID?: string }) {
  const gap = useWindowDimensions().width < 400 ? 10 : 14; // clear space from Back / Pile, and still fits at 360dp
  return (
    <View style={{ marginHorizontal: gap, alignItems: align === 'left' ? 'flex-start' : 'flex-end', flexShrink: 1 }} testID={testID}>
      <Text style={st.statLabel} numberOfLines={1}>{label}</Text><Text style={st.statValue} numberOfLines={1}>{value}</Text>
    </View>);
}
export const Back = ({ onPress }: { onPress: () => void }) => <Pressable onPress={onPress} style={[st.chip, { marginLeft: 0 }]} testID="back" accessibilityLabel="Back"><Text style={T.b}>‹</Text></Pressable>;
/** Page title under the top bar. */
export function Heading({ title, sub }: { title: string; sub?: string }) {
  return <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 }}><Text style={T.h2}>{title}</Text>{sub ? <Text style={T.s}>{sub}</Text> : null}</View>;
}
export function BackupNotice({ compact }: { compact?: boolean }) {
  return (
    <Card style={{ borderWidth: 1, borderColor: C.warnLine, backgroundColor: C.warnBg }}>
      <Text style={[T.h2, { color: C.warn, fontSize: compact ? 16 : 19 }]}>Before you remove anything</Text>
      <Text style={[T.b, { marginTop: 6 }]}>Removing a photo or video here takes it off <Text style={{ fontWeight: '700' }}>this phone</Text>. It does not touch the copy in Google Photos.</Text>
      <Text style={[T.b, { marginTop: 6 }]}>This app <Text style={{ fontWeight: '700' }}>can’t tell</Text> whether an item has been backed up. Android doesn’t share that with other apps. Before removing, open <Text style={{ fontWeight: '700' }}>Google Photos → your profile picture → Backup</Text> and check it says <Text style={{ fontWeight: '700' }}>Backup complete</Text>.</Text>
      {!compact ? <Text style={[T.m, { marginTop: 6 }]}>Also note: if Google Photos’ own “Free up space” or a sync setting is on, deleting a local copy can behave differently. Check backup first and you’ll be fine.</Text> : null}
    </Card>
  );
}
export function Welcome({ onDone }: { onDone: () => void }) {
  return (
    <ScrollView contentContainerStyle={st.pad}>
      <Text style={[T.h1, { marginTop: 12 }]}>Swipe Clean</Text>
      <Text style={[T.b, { color: C.mut, marginVertical: 8 }]}>Go through your phone’s photos and videos at your own pace. Swipe right to keep, left to put it on your Remove pile. You decide every single one. The app never picks for you.</Text>
      <BackupNotice />
      <Card><Text style={T.b}>Nothing leaves your phone unless you tap ⇪ Share and pick an app yourself. The only time it goes online is {UPDATE_CHECK_SHORT}.</Text></Card>
      <Btn kind="pri" title="I understand. Continue" onPress={onDone} testID="welcome-continue" />
    </ScrollView>
  );
}
export function AccessScreen({ onAsk }: { onAsk: () => void }) {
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
export function GradCard({ children, colors = G.ring, style }: { children: React.ReactNode; colors?: readonly [string, string, ...string[]]; style?: any }) {
  return <LinearGradient colors={colors as any} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[{ borderRadius: 20, padding: 16, marginVertical: 6, borderWidth: 1, borderColor: C.gradLine }, style]}>{children}</LinearGradient>;
}
