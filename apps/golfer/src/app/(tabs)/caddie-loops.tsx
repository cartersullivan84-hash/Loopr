// Caddie tab (approved caddies only): rating and earnings, open loops to accept, my loops with round steps.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { getProfile, type Booking, type Profile } from '../../lib/api';
import { acceptLoop, caddieStats, myLoops, nextStep, openLoops, roundContact, watchLoops, type CaddieStats, type Contact } from '../../lib/caddie';
import { money } from '../../lib/pricing';
import { serviceText, teeTimeText } from '../../lib/format';
import { Avatar, ContactButtons } from '../../components/people';
import { Button, ErrorText, s, colors } from '../../components/ui';

const STEP_BUTTON: Partial<Record<Booking['status'], string>> = {
  claimed: 'I’m at the first tee',
  checked_in: 'Start round',
  on_course: 'Finish round',
};
const STEP_LABEL: Partial<Record<Booking['status'], string>> = {
  claimed: 'Accepted', checked_in: 'At the first tee', on_course: 'On the course', completed: 'Done', cancelled: 'Cancelled by golfer',
};

function LoopCard({ b, children }: { b: Booking; children?: React.ReactNode }) {
  const pay = Math.round(Number(b.rate) * 75) / 100;
  return (
    <View style={[s.card, { gap: 8 }]}>
      <View style={s.row}>
        <Text style={{ fontSize: 17, fontWeight: '800' }}>{b.courses?.name}</Text>
        <Text style={{ fontSize: 17, fontWeight: '800' }}>{money(pay)}</Text>
      </View>
      <View style={s.row}>
        <Text style={s.sub}>{teeTimeText(b.tee_time)}</Text>
        <Text style={s.sub}>you keep{Number(b.tip) > 0 ? ` + ${money(Number(b.tip))} tip` : ' + tips'}</Text>
      </View>
      <Text>{serviceText(b)}{b.golfer?.full_name ? ` · ${b.golfer.full_name}` : ''}</Text>
      {children}
    </View>
  );
}

function ActiveLoop({ b, onChanged }: { b: Booking; onChanged: () => void }) {
  const [contact, setContact] = useState<Contact | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { roundContact(b.id).then(setContact).catch(() => {}); }, [b.id, b.status]);
  return (
    <LoopCard b={b}>
      <Text style={{ fontWeight: '700' }}>{STEP_LABEL[b.status]}</Text>
      {contact && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Avatar name={contact.full_name} photo={contact.photo_url} size={40} />
          <Text style={{ fontWeight: '700', flex: 1 }}>{contact.full_name ?? 'Your golfer'}</Text>
        </View>
      )}
      {contact && <ContactButtons name={contact.full_name} phone={contact.phone} />}
      <ErrorText>{error}</ErrorText>
      {STEP_BUTTON[b.status] && (
        <Button title={STEP_BUTTON[b.status]!} busy={busy} onPress={async () => {
          setBusy(true); setError('');
          try { await nextStep(b.id); onChanged(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
        }} />
      )}
    </LoopCard>
  );
}

export default function CaddieTab() {
  const [tab, setTab] = useState<'open' | 'mine'>('open');
  const [open, setOpen] = useState<Booking[]>([]);
  const [mine, setMine] = useState<Booking[]>([]);
  const [stats, setStats] = useState<CaddieStats | null>(null);
  const [me, setMe] = useState<Profile | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [o, m, st, p] = await Promise.all([openLoops(), myLoops(), caddieStats(), getProfile()]);
      setOpen(o); setMine(m); setStats(st); setMe(p); setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); return watchLoops(load); }, [load]));

  async function accept(id: number) {
    setBusyId(id); setError('');
    try {
      await acceptLoop(id);
      await load();
      setTab('mine');
    } catch (e) {
      setError((e as Error).message);
      await load();
    } finally {
      setBusyId(null);
    }
  }

  const active = mine.filter((b) => ['claimed', 'checked_in', 'on_course'].includes(b.status));
  const past = mine.filter((b) => !['claimed', 'checked_in', 'on_course'].includes(b.status));

  return (
    <ScrollView style={s.screen} contentContainerStyle={[s.pad, { gap: 16 }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
      <Pressable accessibilityRole="button" onPress={() => router.push('/account')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Avatar name={me?.full_name} photo={me?.photo_url} size={52} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 20, fontWeight: '800' }}>{me?.full_name ?? 'Caddie'}</Text>
          <Text style={s.sub}>{me?.bio ? me.bio : 'Add a photo and bio in Account'}</Text>
        </View>
      </Pressable>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[
          ['Rating', stats?.rating ? `★ ${Number(stats.rating).toFixed(2)}` : 'New'],
          ['Loops', String(stats?.loops ?? 0)],
          ['This week', money(Number(stats?.earned_week ?? 0))],
        ].map(([k, v]) => (
          <View key={k} style={{ flex: 1, backgroundColor: colors.soft, borderRadius: 12, padding: 12, gap: 2 }}>
            <Text style={{ fontSize: 18, fontWeight: '800' }}>{v}</Text>
            <Text style={s.sub}>{k}</Text>
          </View>
        ))}
      </View>
      <Text style={s.sub}>Total earned: {money(Number(stats?.earned ?? 0))} (your 75% plus tips)</Text>

      <View style={{ flexDirection: 'row', backgroundColor: colors.soft, borderRadius: 999, padding: 4 }}>
        {([['open', `Open loops (${open.length})`], ['mine', `My loops (${active.length})`]] as const).map(([k, label]) => (
          <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} onPress={() => setTab(k)}
            style={{ flex: 1, paddingVertical: 10, borderRadius: 999, alignItems: 'center', backgroundColor: tab === k ? '#fff' : 'transparent' }}>
            <Text style={{ fontWeight: '700' }}>{label}</Text>
          </Pressable>
        ))}
      </View>

      <ErrorText>{error}</ErrorText>

      {tab === 'open' && (open.length === 0
        ? <Text style={s.sub}>No open loops at your courses right now. New requests show up here instantly.</Text>
        : open.map((b) => (
          <LoopCard key={b.id} b={b}>
            <Button title="Accept loop" busy={busyId === b.id} onPress={() => accept(b.id)} />
          </LoopCard>
        )))}

      {tab === 'mine' && (
        <>
          {active.length === 0 && <Text style={s.sub}>No upcoming loops. Accept one from Open loops.</Text>}
          {active.map((b) => <ActiveLoop key={b.id} b={b} onChanged={load} />)}
          {past.length > 0 && <Text style={{ fontSize: 17, fontWeight: '800', marginTop: 8 }}>Past loops</Text>}
          {past.map((b) => <LoopCard key={b.id} b={b}><Text style={s.sub}>{STEP_LABEL[b.status]}</Text></LoopCard>)}
        </>
      )}
    </ScrollView>
  );
}
