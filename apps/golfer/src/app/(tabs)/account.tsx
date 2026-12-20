// Account: photo, name, phone, bio; "Become a caddie"; owner tools; log out.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams, usePathname } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { getProfile, saveProfile, type Profile } from '../../lib/api';
import { myApplication, uploadPhoto, type Application } from '../../lib/caddie';
import { useAuth } from '../../lib/auth';
import { Avatar } from '../../components/people';
import { addCard, cardText, refreshCard } from '../../lib/payments';
import { Button, ErrorText, Field, s, colors } from '../../components/ui';

const CADDIE_STATUS: Record<string, { title: string; detail: string; action?: string; href?: string }> = {
  none: { title: 'Become a Loopr caddie', detail: 'Carry bags at your favorite courses and keep 75% of every loop plus 100% of tips.', action: 'Apply now', href: '/caddie/apply' },
  applying: { title: 'Finish your application', detail: 'Tell us about yourself and pick your courses.', action: 'Continue', href: '/caddie/apply' },
  test_rules: { title: 'Next: Test 1, rules and etiquette', detail: '6 questions. You need 5 right to pass.', action: 'Take Test 1', href: '/caddie/test/rules' },
  test_skills: { title: 'Next: Test 2, caddie skills', detail: 'You passed Test 1. 6 more questions, 5 to pass, and you’re approved.', action: 'Take Test 2', href: '/caddie/test/skills' },
  in_review: { title: 'Application under review', detail: 'You passed both tests. Pull down to refresh.' },
  approved: { title: 'You’re a Loopr caddie', detail: 'Find open loops in the Caddie tab.', action: 'Go to Caddie tab', href: '/caddie-loops' },
  rejected: { title: 'Application not approved', detail: 'You can update your application and try again.', action: 'Update application', href: '/caddie/apply' },
};

export default function Account() {
  const auth = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [app, setApp] = useState<Application | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [bio, setBio] = useState('');
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useFocusEffect(useCallback(() => {
    getProfile()
      .then((p) => { setProfile(p); setName(p.full_name ?? ''); setPhone(p.phone ?? ''); setBio(p.bio ?? ''); })
      .catch((e: Error) => setError(e.message));
  }, []));

  // Reload the caddie status whenever this screen shows again (e.g. back from a test or owner review).
  const pathname = usePathname();
  const params = useLocalSearchParams<{ card?: string }>();
  const [cardBusy, setCardBusy] = useState(false);
  const [card, setCard] = useState<string | null>(null);
  useEffect(() => { setCard(cardText(profile?.card_brand, profile?.card_last4)); }, [profile]);
  // Back from Stripe's card page: read the saved card.
  useEffect(() => {
    if (params.card !== 'done') return;
    setCardBusy(true);
    refreshCard().then((c) => setCard(cardText(c.brand, c.last4))).catch((e: Error) => setError(e.message)).finally(() => setCardBusy(false));
  }, [params.card]);

  async function onAddCard() {
    setError(''); setCardBusy(true);
    try {
      await addCard();
      const c = await refreshCard();
      setCard(cardText(c.brand, c.last4));
    } catch (e) { setError((e as Error).message); }
    finally { setCardBusy(false); }
  }
  useEffect(() => {
    if (pathname === '/account') myApplication().then(setApp).catch(() => {});
  }, [pathname]);

  async function save() {
    setError(''); setSaved(false); setBusy(true);
    try {
      await saveProfile({ full_name: name.trim(), phone: phone.trim(), bio: bio.trim() });
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function changePhoto() {
    setError('');
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
    if (res.canceled || !res.assets[0]) return;
    setPhotoBusy(true);
    try {
      const url = await uploadPhoto(res.assets[0].uri, res.assets[0].mimeType);
      await saveProfile({ photo_url: url });
      setProfile((p) => (p ? { ...p, photo_url: url } : p));
    } catch (e) {
      setError(`Couldn't upload the photo: ${(e as Error).message}`);
    } finally {
      setPhotoBusy(false);
    }
  }

  const st = CADDIE_STATUS[app?.status ?? 'none'];

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Change photo" onPress={changePhoto} disabled={photoBusy}>
          <Avatar name={name} photo={profile?.photo_url} size={96} />
        </Pressable>
        <Pressable onPress={changePhoto} accessibilityRole="button" disabled={photoBusy}>
          <Text style={{ fontWeight: '700' }}>{photoBusy ? 'Uploading…' : profile?.photo_url ? 'Change photo' : 'Add a photo'}</Text>
        </Pressable>
        <Text style={s.sub}>{auth.email}</Text>
      </View>

      <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" />
      <Field label="Mobile number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" />
      <View style={{ gap: 6 }}>
        <Text style={s.label}>Bio</Text>
        <TextInput value={bio} onChangeText={setBio} multiline maxLength={280} placeholderTextColor={colors.grey}
          placeholder="A line about your game. Caddies: this shows on your card when golfers book you."
          style={[s.input, { minHeight: 80, textAlignVertical: 'top' }]} accessibilityLabel="Bio" />
      </View>
      <ErrorText>{error}</ErrorText>
      {saved && <Text style={{ color: colors.green }}>Saved.</Text>}
      <Button title="Save" onPress={save} busy={busy} />

      <View style={[s.card, { gap: 10 }]}>
        <Text style={{ fontSize: 18, fontWeight: '800' }}>Payment</Text>
        <Text style={s.sub}>{card ? `💳 ${card}` : 'Add a card to book. You’re charged after your round, and you add the tip then.'}</Text>
        <Button kind={card ? 'secondary' : 'primary'} title={card ? 'Change card' : 'Add a card'} busy={cardBusy} onPress={onAddCard} />
      </View>

      <View style={[s.card, { gap: 10, backgroundColor: colors.soft, borderColor: colors.soft }]}>
        <Text style={{ fontSize: 18, fontWeight: '800' }}>{st.title}</Text>
        <Text style={s.sub}>{st.detail}</Text>
        {st.action && st.href && <Button title={st.action} onPress={() => router.navigate(st.href as never)} />}
      </View>

      {profile?.role === 'owner' && (
        <View style={[s.card, { gap: 10 }]}>
          <Text style={{ fontSize: 18, fontWeight: '800' }}>Owner tools</Text>
          <Text style={s.sub}>See every caddie and their test scores. Remove anyone who shouldn’t be caddying.</Text>
          <Button kind="secondary" title="Review caddies" onPress={() => router.push('/owner')} />
        </View>
      )}

      <Button kind="secondary" title="Log out" onPress={auth.signOut} />
    </ScrollView>
  );
}
