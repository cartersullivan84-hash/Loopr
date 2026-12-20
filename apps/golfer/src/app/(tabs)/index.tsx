// Home: map of courses on top, "Where are you playing?" sheet below (like a ride app's "Where to?").
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import CourseMap from '../../components/CourseMap';
import { caddiesNearby, getProfile, listCourses, type Course } from '../../lib/api';
import { caddiePrice, forecaddiePrice, money } from '../../lib/pricing';
import { ErrorText, s, colors } from '../../components/ui';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function Home() {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [nearby, setNearby] = useState<Record<number, number>>({});
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    listCourses().then(setCourses).catch((e: Error) => setError(e.message));
    caddiesNearby().then(setNearby).catch(() => {});
    getProfile().then((p) => setName(p.full_name?.split(' ')[0] ?? '')).catch(() => {});
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (courses ?? []).filter((c) => !q || c.name.toLowerCase().includes(q) || (c.town ?? '').toLowerCase().includes(q));
  }, [courses, query]);

  const open = (c: Course) => router.push({ pathname: '/book/[courseId]', params: { courseId: String(c.id) } });

  return (
    <View style={s.screen}>
      <View style={{ flex: 1 }}>
        <CourseMap courses={courses ?? []} onSelect={open} />
        <SafeAreaView edges={['top']} style={{ position: 'absolute', right: 16, top: 8 }}>
          <View style={{ backgroundColor: '#000', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 18 }}>Loopr</Text>
          </View>
        </SafeAreaView>
      </View>

      <View style={{ flex: 1.15, backgroundColor: colors.paper, borderTopLeftRadius: 16, borderTopRightRadius: 16, marginTop: -16 }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontSize: 15, color: colors.grey }}>{greeting()}{name ? `, ${name}` : ''}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.soft, borderRadius: 999, paddingHorizontal: 18 }}>
            <Text style={{ fontSize: 18, marginRight: 10 }}>⛳</Text>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Where are you playing?"
              placeholderTextColor="#555"
              style={{ flex: 1, fontSize: 18, fontWeight: '700', paddingVertical: 14, color: '#000' }}
              accessibilityLabel="Search courses"
            />
          </View>
          <ErrorText>{error}</ErrorText>
          {!courses && !error && <Text style={s.sub}>Loading courses…</Text>}
          {shown.map((c) => (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              onPress={() => open(c)}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 6 }, pressed && { opacity: 0.6 }]}
            >
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 16 }}>🏌️</Text>
              </View>
              <View style={{ flex: 1, borderBottomWidth: 1, borderBottomColor: colors.line, paddingBottom: 10 }}>
                <View style={s.row}>
                  <Text style={{ fontSize: 16, fontWeight: '700' }}>{c.name}</Text>
                  <Text style={{ fontSize: 15, fontWeight: '700' }}>{money(caddiePrice(c.green_fee_18, 18, 'single', false, false).rate)}</Text>
                </View>
                <Text style={s.sub}>{c.town}{nearby[c.id] ? ` · ${nearby[c.id]} caddies available` : ''}</Text>
                <Text style={s.sub}>Forecaddie from {money(forecaddiePrice(c.green_fee_18, 18, 1, false, false).rate)}</Text>
              </View>
            </Pressable>
          ))}
          {courses && shown.length === 0 && <Text style={s.sub}>No course matches "{query}".</Text>}
        </ScrollView>
      </View>
    </View>
  );
}
