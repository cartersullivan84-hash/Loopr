// Book a caddie in two steps, like choosing a ride: 1) tee time + type of caddie, 2) pick the caddie (best rated first).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import CourseMap from '../../components/CourseMap';
import { availableCaddies, caddiesNearby, createBooking, getProfile, listCourses, listHolidays, localDay, type AvailableCaddie, type Course } from '../../lib/api';
import { caddiePrice, demandLabel, forecaddiePrice, isWeekendOrHoliday, money, withDemand } from '../../lib/pricing';
import { Avatar } from '../../components/people';
import { addCard, cardText, refreshCard } from '../../lib/payments';
import { Button, Chip, ErrorText, s, colors } from '../../components/ui';

const DAYS = 14;
const TIMES = Array.from({ length: 21 }, (_, i) => {
  const mins = 6 * 60 + i * 30; // 6:00 AM to 4:00 PM
  return { h: Math.floor(mins / 60), m: mins % 60 };
});
const timeLabel = ({ h, m }: { h: number; m: number }) =>
  `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;

type Choice = 'single' | 'double' | 'fore';
const OPTIONS: { key: Choice; title: string; detail: string; icon: string }[] = [
  { key: 'single', title: 'Single bag', detail: '1 caddie carries 1 bag', icon: '🎒' },
  { key: 'double', title: 'Double bag', detail: '1 caddie carries 2 bags', icon: '👥' },
  { key: 'fore', title: 'Forecaddie', detail: 'Walks ahead for your group · no bags', icon: '🚩' },
];
const CHOICE_LABEL: Record<Choice, string> = { single: 'Single bag', double: 'Double bag', fore: 'Forecaddie' };

export default function ChooseCaddie() {
  // Booking choices also live in the URL so they survive the trip to Stripe's card page and back.
  const q = useLocalSearchParams<{ courseId: string; d?: string; t?: string; h?: string; c?: string; g?: string; o?: string; cd?: string; card?: string }>();
  const { courseId } = q;
  const num = (v: string | undefined, fallback: number) => (v != null && v !== '' && !isNaN(Number(v)) ? Number(v) : fallback);
  const [courses, setCourses] = useState<Course[]>([]);
  const [holidays, setHolidays] = useState<string[]>([]);
  const [nearby, setNearby] = useState<Record<number, number>>({});
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + i + 1);
    return d;
  }), []);
  const [day, setDay] = useState(() => Math.min(DAYS - 1, num(q.d, 0)));
  const [time, setTime] = useState(() => Math.min(TIMES.length - 1, num(q.t, 4))); // 8:00 AM
  const [holes, setHoles] = useState<9 | 18>(q.h === '9' ? 9 : 18);
  const [choice, setChoice] = useState<Choice>(q.c === 'double' || q.c === 'fore' ? q.c : 'single');
  const [golfers, setGolfers] = useState(() => Math.max(1, Math.min(4, num(q.g, 4))));
  const [outing, setOuting] = useState(q.o === '1');
  const [card, setCard] = useState<string | null>(null);
  const [cardBusy, setCardBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState<'details' | 'pick'>('details');
  const [caddies, setCaddies] = useState<AvailableCaddie[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null); // caddie id, or null = any available

  useEffect(() => {
    Promise.all([listCourses(), listHolidays()])
      .then(([cs, hs]) => { setCourses(cs); setHolidays(hs); })
      .catch((e: Error) => setError(e.message));
    caddiesNearby().then(setNearby).catch(() => {});
  }, []);

  const course = courses.find((c) => String(c.id) === courseId);
  const keepPick = useRef<string | null | undefined>(q.cd === undefined ? undefined : q.cd === 'any' ? null : q.cd);
  const resumed = useRef(false);
  useEffect(() => {
    if (!course || resumed.current || q.card !== 'done') return;
    resumed.current = true;
    refreshCard().catch(() => {}).finally(() => choose());
  }, [course]);

  async function onAddCard() {
    if (!course) return;
    setError(''); setCardBusy(true);
    try {
      const back = `/book/${course.id}?d=${day}&t=${time}&h=${holes}&c=${choice}&g=${golfers}&o=${outing ? 1 : 0}&cd=${picked ?? 'any'}`;
      await addCard(back);
      const c = await refreshCard(); // demo mode: the card is saved right away
      setCard(cardText(c.brand, c.last4));
    } catch (e) { setError((e as Error).message); }
    finally { setCardBusy(false); }
  }
  const date = days[day];
  const weekend = isWeekendOrHoliday(localDay(date), holidays);

  const teeTimeDate = () => {
    const t = new Date(date);
    t.setHours(TIMES[time].h, TIMES[time].m);
    return t;
  };

  async function choose() {
    if (!course) return;
    setError(''); setBusy(true); setCaddies(null);
    try {
      const [me, list] = await Promise.all([getProfile(), availableCaddies(course.id, teeTimeDate())]);
      setCard(cardText(me.card_brand, me.card_last4));
      setCaddies(list);
      setPicked(keepPick.current !== undefined && list.some((c) => c.caddie_id === keepPick.current) ? keepPick.current! : list[0]?.caddie_id ?? null);
      keepPick.current = undefined;
      setStep('pick');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function request() {
    if (!course) return;
    setError('');
    setBusy(true);
    try {
      const teeTime = teeTimeDate();
      const b = await createBooking({
        caddieId: picked,
        courseId: course.id, teeTime, holes, outing,
        bag: choice === 'double' ? 'double' : 'single',
        service: choice === 'fore' ? 'forecaddie' : 'caddie',
        golfers: choice === 'fore' ? golfers : choice === 'double' ? 2 : 1,
      });
      router.replace({ pathname: '/round/[id]', params: { id: String(b.id) } });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const priceFor = (c: Choice) => !course ? null : c === 'fore'
    ? forecaddiePrice(course.green_fee_18, holes, golfers, weekend, outing)
    : caddiePrice(course.green_fee_18, holes, c, weekend, outing);
  const price = priceFor(choice);
  const pickedCaddie = caddies?.find((c) => c.caddie_id === picked) ?? null;
  const finalPrice = price ? withDemand(price, pickedCaddie?.demand_add ?? 0) : null;
  const firstName = (n: string | null) => (n ?? 'Caddie').split(' ')[0];

  return (
    <View style={s.screen}>
      <View style={{ height: '34%' }}>
        <CourseMap courses={courses} selectedId={course?.id} nearby={nearby} focus />
        <SafeAreaView edges={['top']} style={{ position: 'absolute', left: 12, top: 4 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => (step === 'pick' ? setStep('details') : router.back())}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, elevation: 3 }}>
            <Text style={{ fontSize: 22, fontWeight: '700' }}>←</Text>
          </Pressable>
        </SafeAreaView>
      </View>

      <View style={{ flex: 1, backgroundColor: colors.paper, borderTopLeftRadius: 16, borderTopRightRadius: 16, marginTop: -16 }}>
        {!course ? (
          <View style={s.pad}>{error ? <ErrorText>{error}</ErrorText> : <Text style={s.sub}>Loading…</Text>}</View>
        ) : (
          step === 'pick' ? (
          <>
            <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
              <View style={{ gap: 2 }}>
                <Text style={{ fontSize: 22, fontWeight: '800' }}>Choose your {choice === 'fore' ? 'forecaddie' : 'caddie'}</Text>
                <Text style={s.sub}>
                  {course.name} · {days[day].toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · {timeLabel(TIMES[time])} · {CHOICE_LABEL[choice]}{choice === 'fore' ? ` (${golfers})` : ''}
                </Text>
                <Pressable accessibilityRole="button" onPress={() => setStep('details')}>
                  <Text style={{ fontWeight: '700', textDecorationLine: 'underline', marginTop: 4 }}>Change time or type</Text>
                </Pressable>
              </View>
              {caddies && caddies.length === 0 && (
                <Text style={s.sub}>No one has this time open yet. Send it to every caddie at {course.name} and the first to accept gets it.</Text>
              )}
              {caddies?.map((c) => {
                const sel = picked === c.caddie_id;
                const tag = demandLabel(c.demand_add);
                return (
                  <Pressable key={c.caddie_id} accessibilityRole="button" accessibilityState={{ selected: sel }} onPress={() => setPicked(c.caddie_id)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, borderWidth: 2, borderColor: sel ? '#000' : 'transparent', backgroundColor: sel ? '#fff' : colors.soft }}>
                    <Avatar name={c.full_name} photo={c.photo_url} size={52} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '800' }}>{c.full_name}</Text>
                      <Text numberOfLines={1} style={s.sub}>{c.rating != null ? `★ ${c.rating.toFixed(2)} · ${c.loops} loops` : 'New caddie'}</Text>
                      {tag && <Text style={{ fontSize: 13, fontWeight: '800' }}>{tag === 'Top rated' ? '🏆 ' : '🔥 '}{tag}</Text>}
                      {!!c.bio && <Text numberOfLines={1} style={{ fontSize: 13, color: colors.grey }}>{c.bio}</Text>}
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={{ fontSize: 17, fontWeight: '800' }}>{money(withDemand(price!, c.demand_add).rate)}</Text>
                      {c.demand_add > 0 && <Text style={s.sub}>+{money(c.demand_add)}</Text>}
                    </View>
                  </Pressable>
                );
              })}
              <Pressable accessibilityRole="button" accessibilityState={{ selected: picked === null }} onPress={() => setPicked(null)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, borderWidth: 2, borderColor: picked === null ? '#000' : 'transparent', backgroundColor: picked === null ? '#fff' : colors.soft }}>
                <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 24 }}>⚡</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 17, fontWeight: '800' }}>Any available caddie</Text>
                  <Text style={s.sub}>Sent to everyone at {course.name}. First to accept.</Text>
                </View>
                <Text style={{ fontSize: 17, fontWeight: '800' }}>{money(price!.rate)}</Text>
              </Pressable>
              <Text style={s.sub}>Top rated and popular caddies are in higher demand, so they cost a couple of dollars more.</Text>
            </ScrollView>
            <View style={{ padding: 16, paddingBottom: 24, borderTopWidth: 1, borderTopColor: colors.line, gap: 8 }}>
              <ErrorText>{error}</ErrorText>
              <Pressable accessibilityRole="button" accessibilityLabel={card ? `Payment: ${card}. Change` : 'Add payment method'} onPress={onAddCard} disabled={cardBusy}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
                <Text style={{ fontSize: 20 }}>💳</Text>
                <Text style={{ flex: 1, fontWeight: '700' }}>{cardBusy ? 'Opening…' : card ?? 'Add payment method'}</Text>
                <Text style={{ fontWeight: '700', textDecorationLine: 'underline' }}>{card ? 'Change' : 'Add'}</Text>
              </Pressable>
              {card
                ? <Button title={`Request ${pickedCaddie ? firstName(pickedCaddie.full_name) : 'any caddie'} · ${money(finalPrice!.rate)}`} onPress={request} busy={busy} />
                : <Button title="Add payment method" onPress={onAddCard} busy={cardBusy} />}
              <Text style={[s.sub, { textAlign: 'center', fontSize: 12 }]}>You’re charged after your round. Tip is added then.</Text>
            </View>
          </>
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
                const p = priceFor(o.key)!;
                const sel = choice === o.key;
                return (
                  <Pressable key={o.key} accessibilityRole="button" accessibilityState={{ selected: sel }} onPress={() => setChoice(o.key)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 12, borderWidth: 2, borderColor: sel ? '#000' : 'transparent', backgroundColor: sel ? '#fff' : colors.soft }}>
                    <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontSize: 26 }}>{o.icon}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 17, fontWeight: '800' }}>{o.title}</Text>
                      <Text style={s.sub}>{o.detail}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={{ fontSize: 17, fontWeight: '800' }}>{money(p.rate)}</Text>
                      {o.key === 'fore' && golfers > 1 && <Text style={s.sub}>{money(Math.round((p.rate / golfers) * 100) / 100)} each</Text>}
                    </View>
                  </Pressable>
                );
              })}

              {choice === 'fore' && (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontWeight: '700', fontSize: 16 }}>Golfers in your group</Text>
                  <View style={{ flexDirection: 'row', backgroundColor: colors.soft, borderRadius: 999, padding: 4 }}>
                    {[1, 2, 3, 4].map((n) => (
                      <Pressable key={n} accessibilityRole="button" accessibilityState={{ selected: golfers === n }} onPress={() => setGolfers(n)}
                        style={{ flex: 1, paddingVertical: 10, borderRadius: 999, alignItems: 'center', backgroundColor: golfers === n ? '#fff' : 'transparent' }}>
                        <Text style={{ fontWeight: '700' }}>{n}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text style={s.sub}>A forecaddie reads greens, spots your shots and rakes bunkers. You carry your own bag or ride a cart.</Text>
                </View>
              )}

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
              <Button title={`Choose your ${choice === 'fore' ? 'forecaddie' : 'caddie'} · from ${money(price!.rate)}`} onPress={choose} busy={busy} />
            </View>
          </>
          )
        )}
      </View>
    </View>
  );
}
