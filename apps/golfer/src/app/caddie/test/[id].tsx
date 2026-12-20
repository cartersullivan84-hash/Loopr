// Caddie Test 1 (rules) and Test 2 (skills). Graded on the server; 5 of 6 to pass.
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { submitTest, TESTS, type TestResult } from '../../../lib/caddie';
import { Button, ErrorText, s, colors } from '../../../components/ui';

export default function Test() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const test = TESTS.find((t) => t.id === id);
  const [answers, setAnswers] = useState<(number | null)[]>(() => (test ? test.qs.map(() => null) : []));
  const [result, setResult] = useState<TestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!test) return <View style={[s.screen, s.pad]}><ErrorText>That test doesn’t exist.</ErrorText></View>;

  async function submit() {
    setError('');
    if (answers.some((a) => a === null)) return setError('Answer every question first.');
    setBusy(true);
    try {
      setResult(await submitTest(test!.id, answers as number[]));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    const isLast = test.id === 'skills';
    return (
      <ScrollView style={s.screen} contentContainerStyle={[s.pad, { alignItems: 'stretch' }]}>
        <Text style={{ fontSize: 56, textAlign: 'center' }}>{result.passed ? '✅' : '⛳'}</Text>
        <Text style={[s.h1, { textAlign: 'center' }]}>{result.passed ? 'You passed!' : 'Not quite'}</Text>
        <Text style={[s.sub, { textAlign: 'center' }]}>
          You got {result.score} of {result.out_of} right. {result.passed ? '' : 'You need 5 to pass. Take another look and try again.'}
        </Text>
        {result.passed && isLast && <Text style={[s.sub, { textAlign: 'center' }]}>You’re approved! Open the Caddie tab and go online to start getting loops.</Text>}
        {result.passed && !isLast && <Button title="Start Test 2" onPress={() => router.replace('/caddie/test/skills')} />}
        {result.passed && isLast && <Button title="Go to Caddie tab" onPress={() => router.navigate('/caddie-loops')} />}
        {!result.passed && <Button title="Try again" onPress={() => { setResult(null); setAnswers(test.qs.map(() => null)); }} />}
      </ScrollView>
    );
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <View style={{ gap: 4 }}>
        <Text style={s.h1}>{test.name}</Text>
        <Text style={s.sub}>6 questions. Get 5 right to pass.</Text>
      </View>
      {test.qs.map(([q, opts], qi) => (
        <View key={qi} style={{ gap: 8 }}>
          <Text style={{ fontSize: 16, fontWeight: '700' }}>{qi + 1}. {q}</Text>
          {opts.map((o, oi) => {
            const sel = answers[qi] === oi;
            return (
              <Pressable key={oi} accessibilityRole="radio" accessibilityState={{ checked: sel }}
                onPress={() => setAnswers(answers.map((a, i) => (i === qi ? oi : a)))}
                style={{ padding: 14, borderRadius: 10, borderWidth: 2, borderColor: sel ? '#000' : colors.line, backgroundColor: sel ? colors.soft : '#fff' }}>
                <Text style={{ fontWeight: sel ? '700' : '400' }}>{o}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
      <ErrorText>{error}</ErrorText>
      <Button title="Submit answers" onPress={submit} busy={busy} />
    </ScrollView>
  );
}
