import { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { getProfile, saveProfile } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Button, ErrorText, Field, s, colors } from '../../components/ui';

export default function Account() {
  const auth = useAuth();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    getProfile()
      .then((p) => { setName(p.full_name ?? ''); setPhone(p.phone ?? ''); })
      .catch((e: Error) => setError(e.message));
  }, []);

  async function save() {
    setError('');
    setSaved(false);
    setBusy(true);
    try {
      await saveProfile({ full_name: name.trim(), phone: phone.trim() });
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.sub}>{auth.email}</Text>
      <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" />
      <Field label="Mobile number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" />
      <ErrorText>{error}</ErrorText>
      {saved && <Text style={{ color: colors.green }}>Saved.</Text>}
      <Button title="Save" onPress={save} busy={busy} />
      <Button kind="secondary" title="Log out" onPress={auth.signOut} />
    </ScrollView>
  );
}
