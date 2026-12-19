import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { cancelBooking, demoAdvance, finishRound, myBookings, type Booking } from '../../lib/api';
import { isDemo } from '../../lib/supabase';
import { money } from '../../lib/pricing';
import { statusText, teeTimeText } from '../../lib/format';
import { Button, Chip, ErrorText, Field, Section, s, colors } from '../../components/ui';

const TIPS = [20, 30, 40];

export default function Round() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [b, setB] = useState<Booking | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tip, setTip] = useState(30);
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [thanks, setThanks] = useState(false);

  const load = useCallback(async () => {
    try {
      const all = await myBookings();
      setB(all.find((x) => String(x.id) === id) ?? null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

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

  if (!b) return <View style={[s.screen, s.pad]}>{error ? <ErrorText>{error}</ErrorText> : <Text style={s.sub}>Loading…</Text>}</View>;

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <View style={{ gap: 4 }}>
        <Text style={s.h1}>{statusText[b.status]}</Text>
        <Text style={s.sub}>{b.courses?.name} · {teeTimeText(b.tee_time)}</Text>
      </View>

      <View style={[s.card, { gap: 8 }]}>
        <View style={s.row}><Text>Round</Text><Text>{b.holes} holes · {b.bag === 'double' ? 'double bag' : 'single bag'}</Text></View>
        <View style={s.row}><Text>Caddie</Text><Text>{b.caddie?.full_name ?? 'Waiting for a caddie'}</Text></View>
        <View style={s.row}><Text>Caddie rate</Text><Text>{money(Number(b.base))}</Text></View>
        {Number(b.weekend_add) > 0 && <View style={s.row}><Text>Weekend or holiday</Text><Text>+{money(Number(b.weekend_add))}</Text></View>}
        {Number(b.outing_add) > 0 && <View style={s.row}><Text>Tournament or outing</Text><Text>+{money(Number(b.outing_add))}</Text></View>}
        {Number(b.tip) > 0 && <View style={s.row}><Text>Tip</Text><Text>{money(Number(b.tip))}</Text></View>}
        <View style={[s.row, { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8 }]}>
          <Text style={{ fontWeight: '800' }}>Total</Text>
          <Text style={{ fontWeight: '800' }}>{money(Number(b.rate) + Number(b.tip))}</Text>
        </View>
      </View>

      {b.status === 'open' && <Text style={s.sub}>We sent your request to caddies at {b.courses?.name}. You'll see their name here once one accepts.</Text>}

      {b.status === 'completed' && !thanks && Number(b.tip) === 0 && (
        <View style={{ gap: 16 }}>
          <Section title="Tip your caddie (100% goes to them)">
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {TIPS.map((t) => <Chip key={t} label={money(t)} selected={tip === t} onPress={() => setTip(t)} />)}
              <Chip label="No tip" selected={tip === 0} onPress={() => setTip(0)} />
            </View>
          </Section>
          <Section title="Rate your caddie">
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {[1, 2, 3, 4, 5].map((n) => <Chip key={n} label={`${n}★`} selected={stars === n} onPress={() => setStars(n)} />)}
            </View>
          </Section>
          <Field label="Anything to add? (optional)" value={comment} onChangeText={setComment} multiline />
          <Button title="Send" busy={busy} onPress={() => run(async () => { await finishRound(b.id, tip, stars, comment.trim() || undefined); setThanks(true); })} />
        </View>
      )}
      {thanks && <Text style={{ color: colors.green, fontWeight: '600' }}>Thanks! Your caddie will see your rating.</Text>}

      <ErrorText>{error}</ErrorText>

      {(b.status === 'open' || b.status === 'claimed') && (
        <Button kind="secondary" title="Cancel request" busy={busy} onPress={() => run(() => cancelBooking(b.id))} />
      )}
      {isDemo && (b.status === 'open' || b.status === 'claimed') && (
        <Button kind="secondary" title={b.status === 'open' ? 'Demo: a caddie accepts' : 'Demo: finish the round'}
          onPress={() => run(async () => demoAdvance(b.id))} />
      )}
    </ScrollView>
  );
}
