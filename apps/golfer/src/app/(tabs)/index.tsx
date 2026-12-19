import { useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { listCourses, type Course } from '../../lib/api';
import { caddiePrice, money } from '../../lib/pricing';
import { ErrorText, s, colors } from '../../components/ui';

export default function BookTab() {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    listCourses().then(setCourses).catch((e: Error) => setError(e.message));
  }, []);

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <FlatList
        data={courses ?? []}
        keyExtractor={(c) => String(c.id)}
        contentContainerStyle={[s.pad, { gap: 12 }]}
        ListHeaderComponent={
          <View style={{ gap: 6, marginBottom: 8 }}>
            <Text style={s.h1}>Where are you playing?</Text>
            <Text style={s.sub}>Pick a course. Caddies there get your request right away.</Text>
            <ErrorText>{error}</ErrorText>
            {!courses && !error && <Text style={s.sub}>Loading courses…</Text>}
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/book/[courseId]', params: { courseId: String(item.id) } })}
            style={({ pressed }) => [s.card, s.row, pressed && { backgroundColor: colors.soft }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 17, fontWeight: '700' }}>{item.name}</Text>
              <Text style={s.sub}>{item.town}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontSize: 17, fontWeight: '700' }}>
                {money(caddiePrice(item.green_fee_18, 18, 'single', false, false).rate)}
              </Text>
              <Text style={s.sub}>18 holes</Text>
            </View>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}
