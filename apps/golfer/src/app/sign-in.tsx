import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../lib/auth';
import { isDemo } from '../lib/supabase';
import { Button, ErrorText, Field, s, colors } from '../components/ui';

export default function SignIn() {
  const auth = useAuth();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  if (auth.signedIn) return <Redirect href="/" />;

  async function submit() {
    setError('');
    setNote('');
    if (!isDemo) {
      if (!/^\S+@\S+\.\S+$/.test(email)) return setError('Enter a valid email.');
      if (password.length < 8) return setError('Password needs at least 8 characters.');
      if (mode === 'up' && !name.trim()) return setError('Add your name so your caddie knows who to meet.');
    }
    setBusy(true);
    try {
      if (mode === 'in') await auth.signIn(email.trim(), password);
      else {
        const { needsConfirm } = await auth.signUp(email.trim(), password, name.trim(), phone.trim());
        if (needsConfirm) setNote('Check your email to confirm your account, then log in.');
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={[s.pad, { paddingTop: 48 }]} keyboardShouldPersistTaps="handled">
          <Text style={[s.h1, { fontSize: 40 }]}>Loopr</Text>
          <Text style={s.sub}>Book a caddie at your favorite public course.</Text>
          {isDemo && (
            <View style={s.banner}>
              <Text>Demo mode: not connected to the server yet. Any email works.</Text>
            </View>
          )}
          {mode === 'up' && (
            <>
              <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" />
              <Field label="Mobile number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" />
            </>
          )}
          <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === 'up' ? 'new-password' : 'current-password'} />
          <ErrorText>{error}</ErrorText>
          {note ? <Text style={{ color: colors.green }}>{note}</Text> : null}
          <Button title={mode === 'in' ? 'Log in' : 'Create account'} onPress={submit} busy={busy} />
          <Pressable onPress={() => setMode(mode === 'in' ? 'up' : 'in')} accessibilityRole="button">
            <Text style={{ textAlign: 'center', fontWeight: '600' }}>
              {mode === 'in' ? 'New to Loopr? Sign up' : 'Already have an account? Log in'}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
