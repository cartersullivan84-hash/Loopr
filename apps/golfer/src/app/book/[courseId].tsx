// Choose your caddie: like choosing a ride type, with each option's price side by side.
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import CourseMap from '../../components/CourseMap';
import { caddiesNearby, createBooking, listCourses, listHolidays, localDay, type Course } from '../../lib/api';
import { caddiePrice, isWeekendOrHoliday, money, type Bag } from '../../lib/pricing';
import { Button, Chip, ErrorText, s, colors } from '../../components/ui';

const DAYS = 14;
const TIMES = Array.from({ length: 21 }, (_, i) => {
  const mins = 6 * 60 + i * 30; // 6:00 AM to 4:00 PM
  return { h: Math.floor(mins / 60), m: mins % 60 };
});
const timeLabel = ({ h, m }: { h: number; m: number }) =>
  `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;

const OPTIONS: { bag: Bag; title: string; detail: string }[] = [
  { bag: 'single', title: 'Single bag', detail: '1 caddie · 1 golfer' },
  { bag: 'double', title: 'Double bag', detail: '1 caddie · 2 golfers' },
];

export default function ChooseCaddie() {
  const { courseId } = useLocalSearchParams<{ courseId: string }>();
  const [courses, setCourses] = useState<Course[]>([]);
  const [holidays, setHolidays] = useState<string[]>([]);
  const [nearby, setNearby] = useState<Record<number, number>>({});
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + i + 1);
    return d;
  }), []);
  const [day, setDay] = useState(0);
  const [time, setTime] = useState(4); // 8:00 AM
  const [holes, setHoles] = useState<9 | 18>(18);
  const [bag, setBag] = useState<Bag>('single');
  const [outing, setOuting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([listCourses(), listHolidays()])
      .then(([cs, hs]) => { setCourses(cs); setHolidays(hs); })
      .catch((e: Error) => setError(e.message));
    caddiesNearby().then(setNearby).catch(() => {});
  }, []);

  const course = courses.find((c) => String(c.id) === courseId);
  const date = days[day];
  const weekend = isWeekendOrHoliday(localDay(date), holidays);

  async function request() {
    if (!course) return;
    setError('');
    setBusy(true);
    try {
      const teeTime = new Date(date);
      teeTime.setHours(TIMES[time].h, TIMES[time].m);
      const b = await createBooking({ courseId: course.id, teeTime, holes, bag, outing });
      router.replace({ pathname: '/round/[id]', params: { id: String(b.id) } });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const price = course ? caddiePrice(course.green_fee_18, holes, bag, weekend, outing) : null;

  return (
    <View style={s.screen}>
      <View style={{ height: '34%' }}>
        <CourseMap courses={courses} selectedId={course?.id} nearby={nearby} focus />
        <SafeAreaView edges={['top']} style={{ position: 'absolute', left: 12, top: 4 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, elevation: 3 }}>
            <Text style={{ fontSize: 22, fontWeight: '700' }}>←</Text>
          </Pressable>
        </SafeAreaView>
      </View>

      <View style={{ flex: 1, backgroundColor: colors.paper, borderTopLeftRadius: 16, borderTopRightRadius: 16, marginTop: -16 }}>
        {!course ? (
          <View style={s.pad}>{error ? <ErrorText>{error}</ErrorText> : <Text style={s.sub}>Loading…</Text>}</View>
        ) : (
          <>
            <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
              <View style={{ alignItems: 'center', gap: 2 }}>
                <Text style={{ fontSize: 22, fontWeight: '800' }}>{course.name}</Text>
                <Text style={s.sub}>{course.town}{nearby[course.id] ? ` · ${nearby[course.id]} caddies available` : ''}</Text>
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {days.map((d, i) => (
                  <Chip key={i} selected={i === day} onPress={() => setDay(i)}
                    label={d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} />
                ))}
              </ScrollView>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {TIMES.map((t, i) => <Chip key={i} label={timeLabel(t)} selected={i === time} onPress={() => setTime(i)} />)}
              </ScrollView>

              <View style={{ flexDirection: 'row', backgroundColor: colors.soft, borderRadius: 999, padding: 4 }}>
                {([18, 9] as const).map((h) => (
                  <Pressable key={h} accessibilityRole="button" accessibilityState={{ selected: holes === h }} onPress={() => setHoles(h)}
                    style={{ flex: 1, paddingVertical: 10, borderRadius: 999, alignItems: 'center', backgroundColor: holes === h ? '#fff' : 'transparent' }}>
                    <Text style={{ fontWeight: '700' }}>{h} holes</Text>
                  </Pressable>
                ))}
              </View>

              {OPTIONS.map((o) => {
                const p = caddiePrice(course.green_fee_18, holes, o.bag, weekend, outing);
                const sel = bag === o.bag;
                return (
                  <Pressable key={o.bag} accessibilityRole="button" accessibilityState={{ selected: sel }} onPress={() => setBag(o.bag)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 12, borderWidth: 2, borderColor: sel ? '#000' : 'transparent', backgroundColor: sel ? '#fff' : colors.soft }}>
                    <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontSize: 26 }}>{o.bag === 'single' ? '🎒' : '👥'}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 17, fontWeight: '800' }}>{o.title}</Text>
                      <Text style={s.sub}>{o.detail}</Text>
                    </View>
                    <Text style={{ fontSize: 17, fontWeight: '800' }}>{money(p.rate)}</Text>
                  </Pressable>
                );
              })}

              <Pressable accessibilityRole="switch" accessibilityState={{ checked: outing }} onPress={() => setOuting(!outing)}
                style={[s.row, { paddingVertical: 6 }]}>
                <View>
                  <Text style={{ fontWeight: '700', fontSize: 16 }}>Tournament or outing</Text>
                  <Text style={s.sub}>Adds $25</Text>
                </View>
                <View style={{ width: 50, height: 30, borderRadius: 15, padding: 3, backgroundColor: outing ? '#000' : colors.line }}>
                  <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: '#fff', marginLeft: outing ? 20 : 0 }} />
                </View>
              </Pressable>
              {weekend && <Text style={s.sub}>Weekend and holiday rounds include a $15 add-on.</Text>}
            </ScrollView>

            <View style={{ padding: 16, paddingBottom: 24, borderTopWidth: 1, borderTopColor: colors.line, gap: 8 }}>
              <ErrorText>{error}</ErrorText>
              <Text style={[s.sub, { textAlign: 'center' }]}>
                {days[day].toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })} · {timeLabel(TIMES[time])} · tip after the round
              </Text>
              <Button title={`Request ${bag === 'single' ? 'Single' : 'Double'} bag · ${money(price!.rate)}`} onPress={request} busy={busy} />
            </View>
          </>
        )}
      </View>
    </View>
  );
}
