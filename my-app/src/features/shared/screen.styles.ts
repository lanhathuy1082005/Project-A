import { StyleSheet } from 'react-native';
import { Colors, Spacing } from '@/constants/theme';

// Shared layout for the list / form screens added with requests, catalog and
// notifications, matching the existing borrow and history screens.
export const screenStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.light.background },
  content: { gap: Spacing.three, padding: Spacing.four },
  title: { color: Colors.light.text, fontSize: 24, fontWeight: '700' },
  subtitle: { color: Colors.light.text, fontSize: 18, fontWeight: '700' },
  description: { color: Colors.light.textSecondary },
  card: {
    gap: Spacing.one,
    padding: Spacing.three,
    borderRadius: 12,
    backgroundColor: Colors.light.backgroundElement,
  },
  cardUnread: { borderLeftWidth: 4, borderLeftColor: '#2563eb' },
  cardTitle: { color: Colors.light.text, fontWeight: '700' },
  detail: { color: Colors.light.textSecondary },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, alignItems: 'center' },
  label: { color: Colors.light.textSecondary, fontWeight: '600' },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.light.textSecondary,
    borderRadius: 8,
    paddingHorizontal: Spacing.three,
    color: Colors.light.text,
  },
  multiline: { minHeight: 96, paddingTop: Spacing.two, textAlignVertical: 'top' },
  chip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.light.textSecondary,
  },
  chipSelected: { backgroundColor: Colors.light.text, borderColor: Colors.light.text },
  chipText: { color: Colors.light.text },
  chipTextSelected: { color: Colors.light.background, fontWeight: '600' },
  link: { color: '#2563eb', textDecorationLine: 'underline' },
  status: { fontWeight: '700' },
  approved: { color: '#15803d' },
  denied: { color: '#b91c1c' },
  pending: { color: '#854d0e' },
  badge: {
    minWidth: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#ffffff', fontWeight: '700', fontSize: 12 },
});
