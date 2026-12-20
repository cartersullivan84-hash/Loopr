// Live round: finding a caddie, then the caddie card and status, then tip and rating.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import CourseMap from '../../components/CourseMap';
import {
  caddiesNearby, demoAdvance, demoRequestedName, finishRound, getCaddieCard, listCourses, myBookings, watchBooking,
  type Booking, type CaddieCard, type Course,
} from '../../lib/api';
import { isDemo } from '../../lib/supabase';
import { money } from '../../lib/pricing';
import { serviceText, teeTimeText } from '../../lib/format';
import { Button, ErrorText, s, colors } from '../../components/ui';
import { Avatar, ContactButtons } from '../../components/people';
import { roundContact, type Contact } from '../../lib/caddie';
import { cancelRound, confirmPaid, confirmTip, payForRound, payTip, type PayMethod } from '../../lib/payments';

const PAY_OPTIONS: { key: PayMethod; title: string; detail: string; icon: string }[] = [
  { key: 'wallet', title: 'Apple Pay or Google Pay', detail: 'One tap on your phone', icon: '📱' },
  { key: 'card', title: 'Credit or debit card', detail: 'Visa, Mastercard, Amex, Discover', icon: '💳' },
  { key: 'cashapp', title: 'Cash App Pay', detail: 'Pay from your Cash App', icon: '💵' },
];

const STEPS: { status: Booking['status']; label: string }[] = [
  { status: 'claimed', label: 'Confirmed' },
  { status: 'checked_in', label: 'At the first tee' },
  { status: 'on_course', label: 'On the course' },
  { status: 'completed', label: 'Done' },
];
const TIPS = [20, 30, 40];

function SearchBar() {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: false }));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <View style={{ height: 4, backgroundColor: colors.line, borderRadius: 2, overflow: 'hidden' }}>
      <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, width: '35%', backgroundColor: '#000',
        left: v.interpolate({ inputRange: [0, 1], outputRange: ['-35%', '100%'] }) }} />
    </View>
  );
}

function Stars({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} accessibilityRole="button" accessibilityLabel={`${n} stars`} onPress={() => onChange(n)} hitSlop={6}>
          <Text style={{ fontSize: 40, color: n <= value ? '#000' : colors.line }}>★</Text>
        </Pressable>
      ))}
    </View>
  );
}

const roundBtn = { width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, elevation: 3 } as const;

export default function Round() {
  const { id, tipped } = useLocalSearchParams<{ id: string; paid?: string; tipped?: string }>();
  const [method, setMethod] = useState<PayMethod>('wallet');
  const [b, setB] = useState<Booking | null>(null);
  const [card, setCard] = useState<CaddieCard | null>(null);
  const [contact, setContact] = useState<Contact | null>(null);
  const [requestedName, setRequestedName] = useState<string | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [nearby, setNearby] = useState<Record<number, number>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tip, setTip] = useState(30);
  const [custom, setCustom] = useState('');
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');

  const load = useCallback(async () => {
    try {
      let all = await myBookings();
      let found = all.find((x) => String(x.id) === id) ?? null;
      // Accepted but not paid: maybe they just paid on Stripe's page. Ask the server.
      if (found && found.status === 'claimed' && !found.paid_at && !isDemo && await confirmPaid(found.id).catch(() => false)) {
        all = await myBookings();
        found = all.find((x) => String(x.id) === id) ?? null;
      }
      setB(found);
      if (found) setRequestedName(found.requested?.full_name ?? demoRequestedName(found.id));
      if (found?.caddie_id && found.paid_at) setCard(await getCaddieCard(found.id));
      if (found && ['claimed', 'checked_in', 'on_course'].includes(found.status)) setContact(await roundContact(found.id));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    if (tipped === '1') confirmTip(Number(id)).catch(() => {});
  }, [id, tipped]);

  useEffect(() => {
    load();
    listCourses().then(setCourses).catch(() => {});
    caddiesNearby().then(setNearby).catch(() => {});
    return watchBooking(Number(id), () => { load(); });
  }, [id, load]);

  async function run(fn: () => Promise<void>) {
    setError('');
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (!b) {
    return <SafeAreaView style={[s.screen, s.pad]}>{error ? <ErrorText>{error}</ErrorText> : <Text style={s.sub}>Loading…</Text>}</SafeAreaView>;
  }

  const total = Number(b.rate) + Number(b.tip);
  const awaitingPay = b.status === 'claimed' && !b.paid_at;
  const firstName = card?.full_name?.split(' ')[0] ?? 'your caddie';

  // After the round: full-screen tip and rating.
  if (b.status === 'completed' && !b.ratings) {
    const tipValue = custom ? Math.max(0, Number(custom) || 0) : tip;
    return (
      <SafeAreaView style={s.screen}>
        <ScrollView contentContainerStyle={[s.pad, { paddingTop: 32 }]} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', gap: 10 }}>
            <Avatar name={card?.full_name} photo={card?.photo_url} size={84} />
            <Text style={{ fontSize: 24, fontWeight: '800', textAlign: 'center' }}>How was your round with {firstName}?</Text>
            <Text style={s.sub}>{b.courses?.name} · {teeTimeText(b.tee_time)}</Text>
          </View>
          <Stars value={stars} onChange={setStars} />
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', textAlign: 'center' }}>Add a tip</Text>
            <Text style={[s.sub, { textAlign: 'center' }]}>100% goes to {firstName}.</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[...TIPS, 0].map((t) => {
                const sel = !custom && tip === t;
                return (
                  <Pressable key={t} accessibilityRole="button" accessibilityState={{ selected: sel }} onPress={() => { setCustom(''); setTip(t); }}
                    style={{ flex: 1, paddingVertical: 14, borderRadius: 10, alignItems: 'center', backgroundColor: sel ? '#000' : colors.soft }}>
                    <Text style={{ fontWeight: '800', color: sel ? '#fff' : '#000' }}>{t ? money(t) : 'None'}</Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput value={custom} onChangeText={(v) => setCustom(v.replace(/[^0-9.]/g, ''))} placeholder="Custom amount" keyboardType="decimal-pad"
              style={[s.input, { textAlign: 'center' }]} placeholderTextColor={colors.grey} accessibilityLabel="Custom tip amount" />
          </View>
          <TextInput value={comment} onChangeText={setComment} placeholder="Say something nice (optional)" multiline
            style={[s.input, { minHeight: 70 }]} placeholderTextColor={colors.grey} accessibilityLabel="Comment" />
          <ErrorText>{error}</ErrorText>
          <Button title={tipValue ? `Done · tip ${money(tipValue)}` : 'Done'} busy={busy}
            onPress={() => run(async () => {
              await finishRound(b.id, tipValue, stars, comment.trim() || undefined);
              if (tipValue > 0) await payTip(b.id);
            })} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const stepIndex = STEPS.findIndex((x) => x.status === b.status);

  return (
    <View style={s.screen}>
      <View style={{ height: '38%' }}>
        <CourseMap courses={courses} selectedId={b.course_id} nearby={nearby} pulse={b.status === 'open'} focus />
        <SafeAreaView edges={['top']} style={{ position: 'absolute', left: 12, top: 4 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={roundBtn}>
            <Text style={{ fontSize: 20, fontWeight: '700' }}>✕</Text>
          </Pressable>
        </SafeAreaView>
      </View>

      <View style={{ flex: 1, backgroundColor: colors.paper, borderTopLeftRadius: 16, borderTopRightRadius: 16, marginTop: -16 }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
          {b.status === 'open' && (
            <>
              <Text style={{ fontSize: 22, fontWeight: '800' }}>
                {b.requested_caddie && requestedName ? `Waiting for ${requestedName.split(' ')[0]} to accept` : `Finding your ${b.service === 'forecaddie' ? 'forecaddie' : 'caddie'}`}
              </Text>
              <SearchBar />
              <Text style={s.sub}>
                {b.requested_caddie && requestedName
                  ? `We sent your request to ${requestedName}. You'll get a text-style alert here when they accept.`
                  : `We sent your request to ${nearby[b.course_id] ? `${nearby[b.course_id]} caddies` : 'caddies'} at ${b.courses?.name}. This usually takes a few minutes.`}
              </Text>
            </>
          )}

          {awaitingPay && (
            <>
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: 22, fontWeight: '800' }}>Your {b.service === 'forecaddie' ? 'forecaddie' : 'caddie'} accepted! 🎉</Text>
                <Text style={s.sub}>Pay now to lock in your round and see who’s carrying your bag.</Text>
              </View>
              <Text style={{ fontWeight: '800', fontSize: 16 }}>How do you want to pay?</Text>
              {PAY_OPTIONS.map((o) => {
                const sel = method === o.key;
                return (
                  <Pressable key={o.key} accessibilityRole="radio" accessibilityState={{ checked: sel }} onPress={() => setMethod(o.key)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, borderWidth: 2, borderColor: sel ? '#000' : 'transparent', backgroundColor: sel ? '#fff' : colors.soft }}>
                    <Text style={{ fontSize: 22 }}>{o.icon}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '800', fontSize: 16 }}>{o.title}</Text>
                      <Text style={s.sub}>{o.detail}</Text>
                    </View>
                    <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
                      {sel && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: '#000' }} />}
                    </View>
                  </Pressable>
                );
              })}
              <Button title={`Pay ${money(Number(b.rate))}`} busy={busy} onPress={() => run(() => payForRound(b.id, method))} />
              <Text style={[s.sub, { fontSize: 12, textAlign: 'center' }]}>Secure checkout by Stripe. Cancel before your round for a full refund.</Text>
            </>
          )}

          {stepIndex >= 0 && !awaitingPay && (
            <>
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: 22, fontWeight: '800' }}>
                  {b.status === 'claimed' ? `${firstName} is your ${b.service === 'forecaddie' ? 'forecaddie' : 'caddie'}` : b.status === 'checked_in' ? `${firstName} is at the first tee` : b.status === 'on_course' ? 'Enjoy your round' : 'Round complete'}
                </Text>
                <Text style={s.sub}>
                  {b.status === 'claimed' ? `Meet at the pro shop 15 minutes before your tee time, ${teeTimeText(b.tee_time)}.` :
                    b.status === 'checked_in' ? 'Look for your caddie near the first tee.' :
                    b.status === 'on_course' ? `${b.holes} holes at ${b.courses?.name}.` : 'Thanks for playing with Loopr.'}
                </Text>
              </View>

              <View style={{ flexDirection: 'row', gap: 4 }}>
                {STEPS.map((x, i) => (
                  <View key={x.status} style={{ flex: 1, gap: 6 }}>
                    <View style={{ height: 4, borderRadius: 2, backgroundColor: i <= stepIndex ? '#000' : colors.line }} />
                    <Text style={{ fontSize: 11, fontWeight: i === stepIndex ? '800' : '500', color: i <= stepIndex ? '#000' : colors.grey }}>{x.label}</Text>
                  </View>
                ))}
              </View>

              {card && (
                <View style={{ gap: 12, padding: 14, borderRadius: 12, backgroundColor: colors.soft }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                    <Avatar name={card.full_name} photo={card.photo_url} size={56} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 17, fontWeight: '800' }}>{card.full_name}</Text>
                      <Text style={s.sub}>{card.rating ? `★ ${Number(card.rating).toFixed(2)}` : 'New caddie'} · {card.loops} loops</Text>
                    </View>
                  </View>
                  {card.bio ? <Text>{card.bio}</Text> : null}
                  {contact && b.status !== 'completed' && <ContactButtons name={contact.full_name} phone={contact.phone} />}
                </View>
              )}
            </>
          )}

          {b.status === 'cancelled' && <Text style={{ fontSize: 22, fontWeight: '800' }}>Request cancelled</Text>}

          <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 14 }}>
            <View style={s.row}><Text style={s.sub}>{b.courses?.name}</Text><Text style={s.sub}>{teeTimeText(b.tee_time)}</Text></View>
            <View style={s.row}><Text>{serviceText(b)}</Text><Text>{money(Number(b.base))}</Text></View>
            {Number(b.weekend_add) > 0 && <View style={s.row}><Text>Weekend or holiday</Text><Text>+{money(Number(b.weekend_add))}</Text></View>}
            {Number(b.outing_add) > 0 && <View style={s.row}><Text>Tournament or outing</Text><Text>+{money(Number(b.outing_add))}</Text></View>}
            {Number(b.demand_add ?? 0) > 0 && <View style={s.row}><Text>In-demand caddie</Text><Text>+{money(Number(b.demand_add))}</Text></View>}
            {Number(b.tip) > 0 && <View style={s.row}><Text>Tip</Text><Text>{money(Number(b.tip))}</Text></View>}
            <View style={s.row}><Text style={{ fontWeight: '800' }}>Total</Text><Text style={{ fontWeight: '800' }}>{money(total)}</Text></View>
          </View>

          <ErrorText>{error}</ErrorText>
          {isDemo && !awaitingPay && ['claimed', 'checked_in', 'on_course'].includes(b.status) && (
            <Button kind="secondary" title="Demo: next step" onPress={() => run(async () => demoAdvance(b.id))} />
          )}
          {(b.status === 'open' || b.status === 'claimed') && (
            <Button kind="secondary" title={b.status === 'open' ? 'Cancel request' : 'Cancel round'} busy={busy} onPress={() => run(() => cancelRound(b.id, !!b.paid_at))} />
          )}
          {(b.status === 'completed' || b.status === 'cancelled') && <Button title="Done" onPress={close} />}
        </ScrollView>
      </View>
    </View>
  );
}
