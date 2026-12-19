import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { myBookings, type Booking } from '../../lib/api';
import { money } from '../../lib/pricing';
import { statusText, teeTimeText } from '../../lib/format';
import { ErrorText, s, colors } from '../../components/ui';

export default function Rounds() {
  const [rows, setRows] = useState<Booking[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await myBookings());
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <FlatList
      style={s.screen}
      data={rows ?? []}
      keyExtractor={(b) => String(b.id)}
      contentContainerStyle={[s.pad, { gap: 12 }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      ListHeaderComponent={<ErrorText>{error}</ErrorText>}
      ListEmptyComponent={rows ? <Text style={s.sub}>No rounds yet. Book a caddie from the Book tab.</Text> : undefined}
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/round/[id]', params: { id: String(item.id) } })}
          style={({ pressed }) => [s.card, pressed && { backgroundColor: colors.soft }]}
        >
          <View style={s.row}>
            <Text style={{ fontSize: 17, fontWeight: '700' }}>{item.courses?.name}</Text>
            <Text style={{ fontWeight: '700' }}>{money(Number(item.rate) + Number(item.tip))}</Text>
          </View>
          <Text style={s.sub}>{teeTimeText(item.tee_time)} · {item.holes} holes{item.bag === 'double' ? ' · double bag' : ''}</Text>
          <Text style={{ fontWeight: '600', color: item.status === 'cancelled' ? colors.grey : colors.ink }}>
            {statusText[item.status]}{item.caddie?.full_name ? ` · ${item.caddie.full_name}` : ''}
          </Text>
        </Pressable>
      )}
    />
  );
}
