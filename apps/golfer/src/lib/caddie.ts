// Caddie side of the one Loopr app: applying, tests, accepting loops, contact, owner review, photos.
// Works against Supabase, or against in-memory sample data in demo mode.
import { Platform } from 'react-native';
import { supabase } from './supabase';
import { demoBookings, demoCourses, demoProfileNow, must, type Booking } from './api';

export type AppStatus = 'applying' | 'test_rules' | 'test_skills' | 'in_review' | 'approved' | 'rejected';
export type Application = { status: AppStatus; experience: string | null; courses: number[] };
export type TestResult = { score: number; out_of: number; passed: boolean; status: AppStatus };
export type Contact = { full_name: string | null; phone: string | null; photo_url: string | null; role: 'golfer' | 'caddie' };
export type CaddieStats = { rating: number | null; ratings: number; loops: number; earned: number; earned_week: number; upcoming: number };
export type Applicant = {
  user_id: string; full_name: string | null; phone: string | null; photo_url: string | null; status: AppStatus;
  experience: string | null; courses: string | null; rules_score: number | null; skills_score: number | null;
};

// Questions shown in the app. The answer key lives only on the server (submit_test).
export const TESTS: { id: 'rules' | 'skills'; name: string; qs: [string, string[]][] }[] = [
  { id: 'rules', name: 'Test 1: Rules and etiquette', qs: [
    ['How many clubs can a golfer carry in their bag during a round?', ['12', '13', '14', '16']],
    ['How long can you search for a lost ball before it is officially lost?', ['1 minute', '3 minutes', '5 minutes', 'As long as it takes']],
    ['Who can you give advice to during a round?', ['Anyone in the group', 'Only the golfer(s) you are caddying for', 'Nobody', 'Only on the green']],
    ['Where should you stand when your golfer is putting?', ['Directly behind them on their line', 'Out of their line and out of their view', 'Right next to the hole', 'Anywhere, it doesn’t matter']],
    ['Another player in the group is hitting. What do you do?', ['Keep walking to save time', 'Stand still, stay quiet and out of their line', 'Clean your golfer’s clubs', 'Talk through the next shot']],
    ['Who usually fixes ball marks and rakes bunkers for your golfer?', ['The golfer', 'The next group', 'You, the caddie', 'The grounds crew']],
  ] },
  { id: 'skills', name: 'Test 2: Caddie skills', qs: [
    ['Your golfer is 152 yards from the front of the green and the pin is 12 yards on. What is the yardage to the pin?', ['140', '152', '164', '176']],
    ['When should you meet your golfer before the round?', ['At the first tee at tee time', 'At the bag drop 15 minutes before tee time', 'After they finish warming up', 'Whenever they text you']],
    ['How do you tend the flagstick for a long putt?', ['Leave it in and walk away', 'Loosen it first and pull it as soon as the ball is struck', 'Pull it before they line up', 'Hold it in the hole until the ball drops']],
    ['Where do you set the bag down near the green?', ['On the green', 'Off the green, on the side toward the next tee', 'In the bunker', 'Behind the golfer’s line']],
    ['The golfer’s ball is on the green. Before lifting it to clean it, you must', ['Ask the group', 'Mark its spot', 'Rake the bunker', 'Nothing, just lift it']],
    ['After raking a bunker, where does the rake go?', ['In the middle of the bunker', 'Wherever the course’s local rule says', 'Back in the golf cart', 'Leave it with the golfer']],
  ] },
];

// ---------- demo state ----------
const DEMO_KEY: Record<'rules' | 'skills', number[]> = { rules: [2, 1, 1, 1, 1, 2], skills: [2, 1, 1, 1, 1, 1] };
let demoApp: Application | null = null;
const demoClaimed = new Set<number>();
let demoOnline = false;
const demoDeclined = new Set<number>();
const demoGolferPool: Booking[] = [];

function seedDemoOpenLoops() {
  if (demoGolferPool.length) return;
  const mk = (id: number, courseId: number, daysAhead: number, h: number, rate: number, service: 'caddie' | 'forecaddie', golfers: number): Booking => {
    const d = new Date(); d.setDate(d.getDate() + daysAhead); d.setHours(h, 0, 0, 0);
    return { id, course_id: courseId, tee_time: d.toISOString(), holes: 18, bag: 'single', outing: false, service, golfers,
      status: 'open', caddie_id: null, base: rate, weekend_add: 0, outing_add: 0, rate, tip: 0,
      courses: { name: demoCourses.find((c) => c.id === courseId)!.name } };
  };
  const req = mk(904, 4, 1, 10, 96.17, 'caddie', 1);
  req.requested_caddie = 'demo'; req.demand_add = 2; req.golfer = { full_name: 'Gary Golfer' };
  demoGolferPool.push(req, mk(901, 6, 1, 8, 22.63, 'caddie', 1), mk(902, 4, 2, 7, 94.17, 'caddie', 1), mk(903, 4, 3, 9, 98.04, 'forecaddie', 4));
}

// ---------- application ----------
export async function myApplication(): Promise<Application | null> {
  if (!supabase) return demoApp;
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id ?? '';
  const app = must(await supabase.from('caddie_applications').select('status, experience').eq('user_id', uid).maybeSingle()) as
    { status: AppStatus; experience: string | null } | null;
  if (!app) return null;
  const cs = must(await supabase.from('caddie_courses').select('course_id').eq('caddie_id', uid)) as { course_id: number }[];
  return { ...app, courses: cs.map((c) => c.course_id) };
}

export async function startApplication(experience: string, availability: Record<string, boolean>, courses: number[]): Promise<void> {
  if (!supabase) {
    demoApp = { status: demoApp && !['applying', 'rejected'].includes(demoApp.status) ? demoApp.status : 'test_rules', experience, courses };
    return;
  }
  must(await supabase.rpc('start_application', { p_experience: experience, p_availability: availability, p_courses: courses }));
}

export async function submitTest(test: 'rules' | 'skills', answers: number[]): Promise<TestResult> {
  if (!supabase) {
    const score = DEMO_KEY[test].filter((k, i) => answers[i] === k).length;
    const passed = score >= 5;
    if (passed && demoApp) demoApp.status = test === 'rules' ? 'test_skills' : 'approved';
    return { score, out_of: 6, passed, status: demoApp?.status ?? 'test_rules' };
  }
  const rows = must(await supabase.rpc('submit_test', { p_test: test, p_answers: answers })) as TestResult[];
  return rows[0];
}

// ---------- caddie work ----------
export async function openLoops(): Promise<Booking[]> {
  if (!supabase) {
    seedDemoOpenLoops();
    return demoGolferPool.filter((b) => b.status === 'open' && !demoDeclined.has(b.id) && demoApp?.courses.includes(b.course_id));
  }
  const { data: auth } = await supabase.auth.getUser();
  return must(await supabase.from('bookings').select('*, courses(name), golfer:profiles!bookings_golfer_id_fkey(full_name)').eq('status', 'open')
    .neq('golfer_id', auth.user?.id ?? '').gte('tee_time', new Date().toISOString()).order('tee_time'));
}

export async function myLoops(): Promise<Booking[]> {
  if (!supabase) return demoGolferPool.filter((b) => demoClaimed.has(b.id));
  const { data: auth } = await supabase.auth.getUser();
  return must(await supabase.from('bookings').select('*, courses(name), golfer:profiles!bookings_golfer_id_fkey(full_name)')
    .eq('caddie_id', auth.user?.id ?? '').order('tee_time', { ascending: false }));
}

export async function acceptLoop(id: number): Promise<void> {
  if (!supabase) {
    const b = demoGolferPool.find((x) => x.id === id);
    if (!b || b.status !== 'open') throw new Error('loop is no longer open');
    b.status = 'claimed'; b.caddie_id = 'demo'; b.paid_at = null; demoClaimed.add(id);
    // Demo: the golfer pays a few seconds later.
    setTimeout(() => { b.paid_at = new Date().toISOString(); demoLoopListeners.forEach((fn) => fn()); }, 4000);
    return;
  }
  must(await supabase.rpc('claim_loop', { p_booking: id }));
}

/** Decline a loop. Sent to you: it goes to every caddie at the standard price. Open to all: it disappears for you only. */
export async function declineLoop(id: number): Promise<void> {
  if (!supabase) {
    const b = demoGolferPool.find((x) => x.id === id);
    if (b && b.requested_caddie) { b.rate = Math.round((b.rate - (b.demand_add ?? 0)) * 100) / 100; b.demand_add = 0; b.requested_caddie = null; }
    else if (b) demoDeclined.add(id);
    return;
  }
  must(await supabase.rpc('decline_loop', { p_booking: id }));
}

/** Online = golfers can pick you in "Choose your caddie". */
export async function isOnline(): Promise<boolean> {
  if (!supabase) return demoOnline;
  const { data: auth } = await supabase.auth.getUser();
  const row = must(await supabase.from('profiles').select('available').eq('id', auth.user?.id ?? '').single()) as { available: boolean };
  return row.available;
}

export async function setOnline(on: boolean): Promise<boolean> {
  if (!supabase) { demoOnline = on; return on; }
  return must(await supabase.rpc('set_available', { p_on: on })) as boolean;
}

/** Give back an accepted loop the golfer hasn't paid for. It opens to other caddies. */
export async function releaseLoop(id: number): Promise<void> {
  if (!supabase) {
    const b = demoGolferPool.find((x) => x.id === id);
    if (b) { b.status = 'open'; b.caddie_id = null; demoClaimed.delete(id); demoDeclined.add(id); }
    return;
  }
  must(await supabase.rpc('release_loop', { p_booking: id }));
}

export async function nextStep(id: number): Promise<void> {
  if (!supabase) {
    const b = demoGolferPool.find((x) => x.id === id);
    const next: Record<string, Booking['status']> = { claimed: 'checked_in', checked_in: 'on_course', on_course: 'completed' };
    if (b && next[b.status]) b.status = next[b.status];
    return;
  }
  must(await supabase.rpc('advance_loop', { p_booking: id }));
}

export async function caddieStats(): Promise<CaddieStats> {
  if (!supabase) {
    const done = demoGolferPool.filter((b) => demoClaimed.has(b.id) && b.status === 'completed');
    const earned = done.reduce((s, b) => s + Number(b.rate) * 0.75, 0);
    return { rating: done.length ? 5 : null, ratings: done.length, loops: done.length, earned, earned_week: earned,
      upcoming: demoGolferPool.filter((b) => demoClaimed.has(b.id) && ['claimed', 'checked_in', 'on_course'].includes(b.status)).length };
  }
  const rows = must(await supabase.rpc('my_caddie_stats')) as CaddieStats[];
  return rows[0];
}

/** Live updates when loops are booked or change. Returns an unsubscribe. */
const demoLoopListeners = new Set<() => void>();
export function watchLoops(onChange: () => void): () => void {
  if (!supabase) { demoLoopListeners.add(onChange); return () => { demoLoopListeners.delete(onChange); }; }
  const client = supabase;
  const ch = client.channel('loops').on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => onChange()).subscribe();
  return () => { client.removeChannel(ch); };
}

// ---------- call / text ----------
export async function roundContact(bookingId: number): Promise<Contact | null> {
  if (!supabase) {
    const mine = demoBookings.find((b) => b.id === bookingId);
    return mine
      ? { full_name: mine.caddie?.full_name ?? 'Your caddie', phone: '630-555-0142', photo_url: null, role: 'caddie' }
      : { full_name: 'Gary Golfer', phone: '630-555-0199', photo_url: null, role: 'golfer' };
  }
  const rows = must(await supabase.rpc('round_contact', { p_booking: bookingId })) as Contact[];
  return rows[0] ?? null;
}

// ---------- owner ----------
export async function applicants(): Promise<Applicant[]> {
  if (!supabase) {
    const me = demoProfileNow();
    return demoApp ? [{ user_id: 'demo', full_name: me.full_name, phone: me.phone, photo_url: me.photo_url, status: demoApp.status,
      experience: demoApp.experience, courses: demoCourses.filter((c) => demoApp!.courses.includes(c.id)).map((c) => c.name).join(', '),
      rules_score: ['test_skills', 'in_review', 'approved'].includes(demoApp.status) ? 6 : null,
      skills_score: ['in_review', 'approved'].includes(demoApp.status) ? 6 : null }] : [];
  }
  return must(await supabase.rpc('caddie_applicants')) as Applicant[];
}

export async function reviewCaddie(userId: string, approve: boolean): Promise<void> {
  if (!supabase) {
    if (demoApp) demoApp.status = approve ? 'approved' : 'rejected';
    return;
  }
  must(await supabase.rpc('review_caddie', { p_user: userId, p_approve: approve }));
}

// ---------- profile photo ----------
export async function uploadPhoto(uri: string, mimeType?: string | null): Promise<string> {
  if (!supabase) return uri;
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error('please log in first');
  const blob = await (await fetch(uri)).blob();
  const ext = (mimeType ?? blob.type ?? 'image/jpeg').includes('png') ? 'png' : 'jpg';
  const path = `${uid}/photo-${Date.now()}.${ext}`;
  const body = Platform.OS === 'web' ? blob : await blob.arrayBuffer();
  const { error } = await supabase.storage.from('avatars').upload(path, body, { contentType: mimeType ?? blob.type ?? 'image/jpeg', upsert: true });
  if (error) throw new Error(error.message);
  const url = supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;
  must(await supabase.from('profiles').update({ photo_url: url }).eq('id', uid));
  return url;
}
