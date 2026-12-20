// Caddie tab (approved caddies only): rating and earnings, open loops to accept, my loops with round steps.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { getProfile, type Booking, type Profile } from '../../lib/api';
import { payoutStatus, setupPayouts } from '../../lib/payments';
import { acceptLoop, caddieStats, declineLoop, releaseLoop, isOnline, myLoops, nextStep, openLoops, roundContact, setOnline, watchLoops, type CaddieStats, type Contact } from '../../lib/caddie';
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
  const unpaid = b.status === 'claimed' && !b.paid_at;
  useEffect(() => { if (!unpaid) roundContact(b.id).then(setContact).catch(() => {}); }, [b.id, b.status, unpaid]);
  if (unpaid) {
    return (
      <LoopCard b={b}>
        <Text style={{ fontWeight: '700' }}>⏳ Waiting for the golfer to pay</Text>
        <Text style={s.sub}>You’ll see their name and number once they pay. If they don’t, you can give the loop back.</Text>
        <ErrorText>{error}</ErrorText>
        <Button kind="secondary" title="Give back this loop" busy={busy} onPress={async () => {
          setBusy(true); setError('');
          try { await releaseLoop(b.id); onChanged(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
        }} />
      </LoopCard>
    );
  }
  return (
    <LoopCard b={b}>
      <Text style={{ fontWeight: '700' }}>✓ Paid · {STEP_LABEL[b.status]}</Text>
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
          try {
            await nextStep(b.id);
            onChanged();
          } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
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
  const [online, setOnlineState] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [payouts, setPayouts] = useState<{ ready: boolean; started: boolean } | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const params = useLocalSearchParams<{ payouts?: string }>();
  useEffect(() => { payoutStatus().then(setPayouts).catch(() => {}); }, [params.payouts]);
  async function onPayouts() {
    setPayBusy(true); setError('');
    try { await setupPayouts(); setPayouts(await payoutStatus()); }
    catch (e) { setError((e as Error).message); }
    finally { setPayBusy(false); }
  }

  const load = useCallback(async () => {
    try {
      const [o, m, st, p, on] = await Promise.all([openLoops(), myLoops(), caddieStats(), getProfile(), isOnline()]);
      setOpen(o); setMine(m); setStats(st); setMe(p); setOnlineState(on); setError('');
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

  async function toggleOnline() {
    setToggling(true); setError('');
    try { setOnlineState(await setOnline(!online)); await load(); }
    catch (e) { setError((e as Error).message); }
    finally { setToggling(false); }
  }

  async function decline(id: number) {
    setBusyId(id); setError('');
    try { await declineLoop(id); await load(); }
    catch (e) { setError((e as Error).message); await load(); }
    finally { setBusyId(null); }
  }

  const forMe = open.filter((b) => me && b.requested_caddie === me.id);
  const openToAll = open.filter((b) => !b.requested_caddie);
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

      <Pressable accessibilityRole="switch" accessibilityState={{ checked: online, busy: toggling }} accessibilityLabel="Available for loops"
        onPress={toggleOnline} disabled={toggling}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 14, backgroundColor: online ? colors.green : '#000' }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: '#fff', fontSize: 18, fontWeight: '800' }}>{online ? 'You’re online' : 'You’re offline'}</Text>
          <Text style={{ color: '#fff', opacity: 0.85 }}>
            {online ? 'Golfers can pick you for tee times at your courses.' : 'Go online so golfers can book you.'}
          </Text>
        </View>
        <View style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: '#fff' }}>
          <Text style={{ fontWeight: '800' }}>{toggling ? '…' : online ? 'Go offline' : 'Go online'}</Text>
        </View>
      </Pressable>

      {payouts && !payouts.ready && (
        <View style={[s.card, { gap: 8 }]}>
          <Text style={{ fontSize: 17, fontWeight: '800' }}>{payouts.started ? 'Finish payout setup' : 'Set up payouts'}</Text>
          <Text style={s.sub}>Add your bank account with Stripe so your 75% and tips go straight to you.</Text>
          <Button title={payouts.started ? 'Continue with Stripe' : 'Set up payouts'} busy={payBusy} onPress={onPayouts} />
        </View>
      )}
      {payouts?.ready && <Text style={{ color: colors.green, fontWeight: '700' }}>✓ Payouts are set up. Your earnings go to your bank.</Text>}

      <View style={{ flexDirection: 'row', backgroundColor: colors.soft, borderRadius: 999, padding: 4 }}>
        {([['open', `Requests (${online ? forMe.length + openToAll.length : 0})`], ['mine', `My loops (${active.length})`]] as const).map(([k, label]) => (
          <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} onPress={() => setTab(k)}
            style={{ flex: 1, paddingVertical: 10, borderRadius: 999, alignItems: 'center', backgroundColor: tab === k ? '#fff' : 'transparent' }}>
            <Text style={{ fontWeight: '700' }}>{label}</Text>
          </Pressable>
        ))}
      </View>

      <ErrorText>{error}</ErrorText>

      {tab === 'open' && !online && (
        <Text style={s.sub}>You’re offline. Go online to get requests from golfers and see open loops at your courses.</Text>
      )}
      {tab === 'open' && online && (
        <>
          {forMe.length > 0 && <Text style={{ fontSize: 17, fontWeight: '800' }}>Golfers picked you</Text>}
          {forMe.map((b) => (
            <LoopCard key={b.id} b={b}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}><Button kind="secondary" title="Decline" busy={busyId === b.id} onPress={() => decline(b.id)} /></View>
                <View style={{ flex: 1 }}><Button title="Accept" busy={busyId === b.id} onPress={() => accept(b.id)} /></View>
              </View>
            </LoopCard>
          ))}
          {forMe.length > 0 && openToAll.length > 0 && <Text style={{ fontSize: 17, fontWeight: '800', marginTop: 8 }}>Open to all caddies</Text>}
          {forMe.length + openToAll.length === 0 && <Text style={s.sub}>No requests right now. New ones show up here instantly.</Text>}
          {openToAll.map((b) => (
            <LoopCard key={b.id} b={b}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}><Button kind="secondary" title="Decline" busy={busyId === b.id} onPress={() => decline(b.id)} /></View>
                <View style={{ flex: 1 }}><Button title="Accept" busy={busyId === b.id} onPress={() => accept(b.id)} /></View>
              </View>
            </LoopCard>
          ))}
        </>
      )}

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
