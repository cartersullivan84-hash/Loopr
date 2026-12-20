// Avatar (photo or initials) and Uber-style Call / Text buttons.
import { Image, Linking, Pressable, Text, View } from 'react-native';
import { colors } from './ui';

export function initials(name: string | null | undefined) {
  return (name ?? '?').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
}

export function Avatar({ name, photo, size = 56 }: { name: string | null | undefined; photo?: string | null; size?: number }) {
  if (photo) {
    return <Image source={{ uri: photo }} accessibilityLabel={name ?? 'Photo'} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.soft }} />;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontSize: size * 0.36, fontWeight: '800' }}>{initials(name)}</Text>
    </View>
  );
}

export function ContactButtons({ name, phone }: { name: string | null; phone: string | null }) {
  const first = name?.split(' ')[0] ?? 'them';
  if (!phone) return <Text style={{ color: colors.grey }}>{first} hasn't added a phone number yet.</Text>;
  const digits = phone.replace(/[^0-9+]/g, '');
  const btn = { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: 999, backgroundColor: colors.soft } as const;
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Call ${first}`} style={btn} onPress={() => Linking.openURL(`tel:${digits}`)}>
          <Text style={{ fontSize: 16 }}>📞</Text><Text style={{ fontWeight: '700' }}>Call</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Text ${first}`} style={btn} onPress={() => Linking.openURL(`sms:${digits}`)}>
          <Text style={{ fontSize: 16 }}>💬</Text><Text style={{ fontWeight: '700' }}>Text</Text>
        </Pressable>
      </View>
      <Text style={{ color: colors.grey, textAlign: 'center', fontSize: 13 }}>{first}: {phone}</Text>
    </View>
  );
}
