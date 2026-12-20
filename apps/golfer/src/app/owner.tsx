// Owner: review caddie applications (test scores, courses, experience) and approve or reject.
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { applicants, reviewCaddie, type Applicant } from '../lib/caddie';
import { Avatar } from '../components/people';
import { Button, ErrorText, s, colors } from '../components/ui';

const LABEL: Record<string, string> = {
  applying: 'Started', test_rules: 'Taking Test 1', test_skills: 'Taking Test 2', in_review: 'Ready for review', approved: 'Approved (passed both tests)', rejected: 'Rejected',
};

export default function Owner() {
  const [rows, setRows] = useState<Applicant[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setRows(await applicants()); setError(''); } catch (e) { setError((e as Error).message); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function decide(a: Applicant, approve: boolean) {
    setBusy(a.user_id + approve); setError('');
    try { await reviewCaddie(a.user_id, approve); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Caddies</Text>
      <ErrorText>{error}</ErrorText>
      {rows && rows.length === 0 && <Text style={s.sub}>No applications yet. They show up here when someone taps “Become a caddie”.</Text>}
      {rows?.map((a) => (
        <View key={a.user_id} style={[s.card, { gap: 8 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar name={a.full_name} photo={a.photo_url} size={48} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 17, fontWeight: '800' }}>{a.full_name ?? 'No name yet'}</Text>
              <Text style={{ color: a.status === 'in_review' ? colors.ink : colors.grey, fontWeight: a.status === 'in_review' ? '700' : '400' }}>{LABEL[a.status]}</Text>
            </View>
          </View>
          {a.phone && <Text style={s.sub}>Phone: {a.phone}</Text>}
          {a.courses && <Text style={s.sub}>Courses: {a.courses}</Text>}
          <Text style={s.sub}>Test 1: {a.rules_score ?? '–'}/6 · Test 2: {a.skills_score ?? '–'}/6</Text>
          {a.experience && <Text>“{a.experience}”</Text>}
          {a.status !== 'approved' && a.status !== 'rejected' && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}><Button title="Approve" busy={busy === a.user_id + 'true'} disabled={a.status !== 'in_review'} onPress={() => decide(a, true)} /></View>
              <View style={{ flex: 1 }}><Button kind="secondary" title="Reject" busy={busy === a.user_id + 'false'} onPress={() => decide(a, false)} /></View>
            </View>
          )}
          {a.status === 'approved' && <Button kind="secondary" title="Remove caddie" busy={busy === a.user_id + 'false'} onPress={() => decide(a, false)} />}
          {a.status === 'rejected' && <Button kind="secondary" title="Approve anyway" busy={busy === a.user_id + 'true'} onPress={() => decide(a, true)} />}
        </View>
      ))}
    </ScrollView>
  );
}
