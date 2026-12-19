import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { createBooking, listCourses, listHolidays, localDay, type Course } from '../../lib/api';
import { caddiePrice, isWeekendOrHoliday, money, type Bag } from '../../lib/pricing';
import { Button, Chip, ErrorText, Section, s, colors } from '../../components/ui';

const DAYS = 14;
const TIMES = Array.from({ length: 21 }, (_, i) => {
  const mins = 6 * 60 + i * 30; // 6:00 AM to 4:00 PM
  return { h: Math.floor(mins / 60), m: mins % 60 };
});
const timeLabel = ({ h, m }: { h: number; m: number }) =>
  `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;

export default function BookCourse() {
  const { courseId } = useLocalSearchParams<{ courseId: string }>();
  const [course, setCourse] = useState<Course | null>(null);
  const [holidays, setHolidays] = useState<string[]>([]);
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
      .then(([cs, hs]) => {
        setCourse(cs.find((c) => String(c.id) === courseId) ?? null);
        setHolidays(hs);
      })
      .catch((e: Error) => setError(e.message));
  }, [courseId]);

  if (!course) {
    return <View style={[s.screen, s.pad]}>{error ? <ErrorText>{error}</ErrorText> : <Text style={s.sub}>Loading…</Text>}</View>;
  }

  const date = days[day];
  const weekend = isWeekendOrHoliday(localDay(date), holidays);
  const price = caddiePrice(course.green_fee_18, holes, bag, weekend, outing);

  async function book() {
    setError('');
    setBusy(true);
    try {
      const teeTime = new Date(date);
      teeTime.setHours(TIMES[time].h, TIMES[time].m);
      const b = await createBooking({ courseId: course!.id, teeTime, holes, bag, outing });
      router.replace({ pathname: '/round/[id]', params: { id: String(b.id) } });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <View style={s.screen}>
      <ScrollView contentContainerStyle={s.pad}>
        <View>
          <Text style={s.h1}>{course.name}</Text>
          <Text style={s.sub}>{course.town}</Text>
        </View>

        <Section title="Day">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {days.map((d, i) => (
              <Chip key={i} selected={i === day} onPress={() => setDay(i)}
                label={d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} />
            ))}
          </ScrollView>
        </Section>

        <Section title="Tee time">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {TIMES.map((t, i) => <Chip key={i} label={timeLabel(t)} selected={i === time} onPress={() => setTime(i)} />)}
          </View>
        </Section>

        <Section title="Round">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip label="18 holes" selected={holes === 18} onPress={() => setHoles(18)} />
            <Chip label="9 holes" selected={holes === 9} onPress={() => setHoles(9)} />
            <Chip label="Single bag" selected={bag === 'single'} onPress={() => setBag('single')} />
            <Chip label="Double bag (2 golfers)" selected={bag === 'double'} onPress={() => setBag('double')} />
            <Chip label="Tournament or outing" selected={outing} onPress={() => setOuting(!outing)} />
          </View>
        </Section>

        <View style={[s.card, { gap: 8 }]}>
          <View style={s.row}><Text>Caddie rate</Text><Text>{money(price.base)}</Text></View>
          {price.weekendAdd > 0 && <View style={s.row}><Text>Weekend or holiday</Text><Text>+{money(price.weekendAdd)}</Text></View>}
          {price.outingAdd > 0 && <View style={s.row}><Text>Tournament or outing</Text><Text>+{money(price.outingAdd)}</Text></View>}
          <View style={[s.row, { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8 }]}>
            <Text style={{ fontWeight: '800', fontSize: 17 }}>Total</Text>
            <Text style={{ fontWeight: '800', fontSize: 17 }}>{money(price.rate)}</Text>
          </View>
          <Text style={s.sub}>Tip is separate and goes 100% to your caddie. Most golfers tip $20 to $40.</Text>
        </View>

        <ErrorText>{error}</ErrorText>
        <Button title={`Request caddie · ${money(price.rate)}`} onPress={book} busy={busy} />
      </ScrollView>
    </View>
  );
}
