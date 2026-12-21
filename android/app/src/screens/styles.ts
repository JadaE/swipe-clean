import { StyleSheet } from 'react-native';
import { C, onTheme } from '../theme';
// Moved out of App.tsx unchanged (JC-413 item 6: split App.tsx into screen modules).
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
export { st };
