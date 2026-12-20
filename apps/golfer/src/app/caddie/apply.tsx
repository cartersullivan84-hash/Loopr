// Become a caddie, step 1: about you, when you can work, and your courses.
import { useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { listCourses, type Course } from '../../lib/api';
import { myApplication, startApplication } from '../../lib/caddie';
import { Button, Chip, ErrorText, Section, s, colors } from '../../components/ui';

const TIMES: [string, string][] = [
  ['weekday_mornings', 'Weekday mornings'], ['weekday_afternoons', 'Weekday afternoons'],
  ['weekend_mornings', 'Weekend mornings'], ['weekend_afternoons', 'Weekend afternoons'],
];

export default function Apply() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [avail, setAvail] = useState<Record<string, boolean>>({ weekend_mornings: true });
  const [experience, setExperience] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    listCourses().then(setCourses).catch((e: Error) => setError(e.message));
    myApplication().then((a) => {
      if (!a) return;
      setExperience(a.experience ?? '');
      setPicked(a.courses);
    }).catch(() => {});
  }, []);

  async function next() {
    setError('');
    if (!experience.trim()) return setError('Tell us a little about your golf or caddie experience.');
    if (!picked.length) return setError('Pick at least one course you can work at.');
    if (!Object.values(avail).some(Boolean)) return setError('Pick at least one time you can work.');
    setBusy(true);
    try {
      await startApplication(experience.trim(), avail, picked);
      const a = await myApplication();
      router.replace(a?.status === 'test_skills' ? '/caddie/test/skills' : a?.status === 'test_rules' ? '/caddie/test/rules' : '/account');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <View style={{ gap: 6 }}>
        <Text style={s.h1}>Become a caddie</Text>
        <Text style={s.sub}>Step 1 of 3. Then two short tests. Get 5 of 6 right on each and you’re approved.</Text>
      </View>

      <Section title="Your experience">
        <TextInput value={experience} onChangeText={setExperience} multiline maxLength={500} placeholderTextColor={colors.grey}
          placeholder="For example: I play to a 12 handicap and caddied two summers at a private club."
          style={[s.input, { minHeight: 90, textAlignVertical: 'top' }]} accessibilityLabel="Your experience" />
      </Section>

      <Section title="When can you work?">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {TIMES.map(([k, label]) => <Chip key={k} label={label} selected={!!avail[k]} onPress={() => setAvail({ ...avail, [k]: !avail[k] })} />)}
        </View>
      </Section>

      <Section title="Which courses?">
        <Text style={s.sub}>You’ll see loops booked at these courses.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {courses.map((c) => (
            <Chip key={c.id} label={c.name} selected={picked.includes(c.id)}
              onPress={() => setPicked(picked.includes(c.id) ? picked.filter((x) => x !== c.id) : [...picked, c.id])} />
          ))}
        </View>
      </Section>

      <ErrorText>{error}</ErrorText>
      <Button title="Continue to Test 1" onPress={next} busy={busy} />
    </ScrollView>
  );
}
