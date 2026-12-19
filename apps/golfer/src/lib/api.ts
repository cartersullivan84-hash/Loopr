// Everything the golfer app reads or writes goes through here.
// With Supabase keys it talks to the real backend; without them it uses sample data in memory.
import { supabase } from './supabase';
import { caddiePrice, isWeekendOrHoliday, type Bag } from './pricing';

export type Course = { id: number; name: string; town: string | null; green_fee_18: number };

export type BookingStatus = 'open' | 'claimed' | 'on_course' | 'completed' | 'cancelled';

export type Booking = {
  id: number;
  course_id: number;
  tee_time: string;
  holes: 9 | 18;
  bag: Bag;
  outing: boolean;
  status: BookingStatus;
  caddie_id: string | null;
  base: number;
  weekend_add: number;
  outing_add: number;
  rate: number;
  tip: number;
  courses?: { name: string } | null;
  caddie?: { full_name: string | null } | null;
};

export type Profile = { id: string; full_name: string | null; phone: string | null };

export type NewBooking = { courseId: number; teeTime: Date; holes: 9 | 18; bag: Bag; outing: boolean };

// ---------- demo data (used until Supabase is connected) ----------
const demoCourses: Course[] = [
  { id: 1, name: 'Willowcrest', town: 'Oak Brook', green_fee_18: 95 },
  { id: 2, name: 'Mistwood', town: 'Romeoville', green_fee_18: 65 },
  { id: 3, name: 'Bolingbrook', town: 'Bolingbrook', green_fee_18: 90 },
  { id: 4, name: 'Seven Bridges', town: 'Woodridge', green_fee_18: 129 },
  { id: 5, name: 'Highlands of Elgin', town: 'Elgin', green_fee_18: 44 },
  { id: 6, name: 'Belmont', town: 'Downers Grove', green_fee_18: 31 },
  { id: 7, name: 'Oak Brook', town: 'Oak Brook', green_fee_18: 57 },
  { id: 8, name: 'Arrowhead', town: 'Wheaton', green_fee_18: 68 },
];
const demoHolidays = ['2027-01-01', '2027-05-31', '2027-07-05', '2027-09-06', '2027-11-25'];
const demoBookings: Booking[] = [];
let demoProfile: Profile = { id: 'demo', full_name: 'Demo Golfer', phone: null };

export const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

// ---------- API ----------
export async function listCourses(): Promise<Course[]> {
  if (!supabase) return demoCourses;
  return must(await supabase.from('courses').select('id, name, town, green_fee_18').eq('active', true).order('name'));
}

export async function listHolidays(): Promise<string[]> {
  if (!supabase) return demoHolidays;
  const rows = must(await supabase.from('holidays').select('day'));
  return rows.map((r: { day: string }) => r.day);
}

export async function createBooking(b: NewBooking): Promise<Booking> {
  if (!supabase) {
    const course = demoCourses.find((c) => c.id === b.courseId)!;
    const p = caddiePrice(course.green_fee_18, b.holes, b.bag, isWeekendOrHoliday(localDay(b.teeTime), demoHolidays), b.outing);
    const booking: Booking = {
      id: demoBookings.length + 1,
      course_id: b.courseId,
      tee_time: b.teeTime.toISOString(),
      holes: b.holes,
      bag: b.bag,
      outing: b.outing,
      status: 'open',
      caddie_id: null,
      base: p.base,
      weekend_add: p.weekendAdd,
      outing_add: p.outingAdd,
      rate: p.rate,
      tip: 0,
      courses: { name: course.name },
    };
    demoBookings.unshift(booking);
    return booking;
  }
  return must(
    await supabase
      .rpc('create_booking', {
        p_course: b.courseId,
        p_tee_time: b.teeTime.toISOString(),
        p_holes: b.holes,
        p_bag: b.bag,
        p_outing: b.outing,
      })
      .single<Booking>(),
  );
}

export async function myBookings(): Promise<Booking[]> {
  if (!supabase) return [...demoBookings];
  const { data: auth } = await supabase.auth.getUser();
  return must(
    await supabase
      .from('bookings')
      .select('*, courses(name), caddie:profiles!bookings_caddie_id_fkey(full_name)')
      .eq('golfer_id', auth.user?.id ?? '')
      .order('tee_time', { ascending: false }),
  );
}

export async function cancelBooking(id: number): Promise<void> {
  if (!supabase) {
    const b = demoBookings.find((x) => x.id === id);
    if (b) b.status = 'cancelled';
    return;
  }
  must(await supabase.rpc('cancel_booking', { p_booking: id }));
}

export async function finishRound(id: number, tip: number, stars: number, comment?: string): Promise<void> {
  if (!supabase) {
    const b = demoBookings.find((x) => x.id === id);
    if (b) b.tip = tip;
    return;
  }
  must(await supabase.rpc('finish_round', { p_booking: id, p_tip: tip, p_stars: stars, p_comment: comment ?? null }));
}

export async function getProfile(): Promise<Profile> {
  if (!supabase) return demoProfile;
  const { data: auth } = await supabase.auth.getUser();
  return must(await supabase.from('profiles').select('id, full_name, phone').eq('id', auth.user?.id ?? '').single<Profile>());
}

export async function saveProfile(fields: { full_name: string; phone: string }): Promise<void> {
  if (!supabase) {
    demoProfile = { ...demoProfile, ...fields };
    return;
  }
  const { data: auth } = await supabase.auth.getUser();
  must(await supabase.from('profiles').update(fields).eq('id', auth.user?.id ?? ''));
}

/** Demo only: pretend a caddie claimed the loop and finished it, so tipping can be tried. */
export function demoAdvance(id: number) {
  const b = demoBookings.find((x) => x.id === id);
  if (!b) return;
  if (b.status === 'open') {
    b.status = 'claimed';
    b.caddie = { full_name: 'Jake M.' };
  } else if (b.status === 'claimed') b.status = 'completed';
}
