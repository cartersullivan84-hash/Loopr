// Small shared UI pieces in the Uber-style black and white look of the prototype.
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

export const colors = { ink: '#000', paper: '#fff', grey: '#6b6b6b', line: '#e2e2e2', soft: '#f3f3f3', green: '#05944f', red: '#c1121f' };

export function Button({ title, onPress, busy, kind = 'primary', disabled }: {
  title: string; onPress: () => void; busy?: boolean; kind?: 'primary' | 'secondary'; disabled?: boolean;
}) {
  const primary = kind === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={busy || disabled}
      style={({ pressed }) => [s.btn, primary ? s.btnPrimary : s.btnSecondary, (pressed || disabled) && { opacity: 0.6 }]}
    >
      {busy ? <ActivityIndicator color={primary ? colors.paper : colors.ink} /> : (
        <Text style={[s.btnText, { color: primary ? colors.paper : colors.ink }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.grey} style={s.input} {...props} />
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[s.chip, selected && { backgroundColor: colors.ink, borderColor: colors.ink }]}
    >
      <Text style={{ fontWeight: '600', color: selected ? colors.paper : colors.ink }}>{label}</Text>
    </Pressable>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Text style={s.section}>{title}</Text>
      {children}
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <Text style={{ color: colors.red }}>{children}</Text> : null;
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: 20, gap: 20 },
  h1: { fontSize: 30, fontWeight: '800', color: colors.ink },
  sub: { fontSize: 15, color: colors.grey },
  section: { fontSize: 18, fontWeight: '700' },
  label: { fontSize: 14, fontWeight: '600' },
  input: { backgroundColor: colors.soft, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.ink },
  btn: { borderRadius: 8, paddingVertical: 15, alignItems: 'center' },
  btnPrimary: { backgroundColor: colors.ink },
  btnSecondary: { backgroundColor: colors.soft },
  btnText: { fontSize: 16, fontWeight: '700' },
  chip: { borderWidth: 1, borderColor: colors.line, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
  card: { borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 16, gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  banner: { backgroundColor: '#fff4cc', padding: 10, borderRadius: 8 },
});
