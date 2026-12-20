// Everything the golfer app reads or writes goes through here.
// With Supabase keys it talks to the real backend; without them it uses sample data in memory.
import { supabase } from './supabase';
import { caddiePrice, demandAdd, forecaddiePrice, isWeekendOrHoliday, withDemand, type Bag, type Service } from './pricing';

export type Course = { id: number; name: string; town: string | null; green_fee_18: number; lat: number | null; lng: number | null };

export type BookingStatus = 'open' | 'claimed' | 'checked_in' | 'on_course' | 'completed' | 'cancelled';

export type Booking = {
  id: number;
  course_id: number;
  tee_time: string;
  holes: 9 | 18;
  bag: Bag;
  outing: boolean;
  service: Service;
  golfers: number;
  status: BookingStatus;
  caddie_id: string | null;
  base: number;
  weekend_add: number;
  outing_add: number;
  demand_add?: number;
  requested_caddie?: string | null;
  paid_at?: string | null;
  rate: number;
  tip: number;
  courses?: { name: string } | null;
  caddie?: { full_name: string | null } | null;
  golfer?: { full_name: string | null } | null;
  requested?: { full_name: string | null } | null;
  ratings?: { stars: number } | null;
};

export type CaddieCard = {
  caddie_id: string;
  full_name: string | null;
  photo_url: string | null;
  bio?: string | null;
  rating: number | null;
  loops: number;
  caddie_since: string;
};

export type Profile = {
  id: string; full_name: string | null; phone: string | null; photo_url: string | null; bio: string | null; role: 'golfer' | 'caddie' | 'owner';
  card_brand: string | null; card_last4: string | null; payouts_ready: boolean;
};

export type NewBooking = { courseId: number; teeTime: Date; holes: 9 | 18; bag: Bag; outing: boolean; service: Service; golfers: number; caddieId?: string | null };

/** A caddie the golfer can pick for their tee time. */
export type AvailableCaddie = {
  caddie_id: string;
  full_name: string | null;
  photo_url: string | null;
  bio: string | null;
  rating: number | null;
  loops: number;
  demand_add: number;
};

// ---------- demo data (used until Supabase is connected) ----------
export const demoCourses: Course[] = [
  { id: 1, name: 'Willowcrest', town: 'Oak Brook', green_fee_18: 95, lat: 41.846, lng: -87.951 },
  { id: 2, name: 'Mistwood', town: 'Romeoville', green_fee_18: 65, lat: 41.637, lng: -88.107 },
  { id: 3, name: 'Bolingbrook', town: 'Bolingbrook', green_fee_18: 90, lat: 41.676, lng: -88.096 },
  { id: 4, name: 'Seven Bridges', town: 'Woodridge', green_fee_18: 129, lat: 41.748, lng: -88.058 },
  { id: 5, name: 'Highlands of Elgin', town: 'Elgin', green_fee_18: 44, lat: 42.058, lng: -88.33 },
  { id: 6, name: 'Belmont', town: 'Downers Grove', green_fee_18: 31, lat: 41.801, lng: -88.005 },
  { id: 7, name: 'Oak Brook', town: 'Oak Brook', green_fee_18: 57, lat: 41.829, lng: -87.962 },
  { id: 8, name: 'Arrowhead', town: 'Wheaton', green_fee_18: 68, lat: 41.844, lng: -88.148 },
];
const demoNearby: Record<number, number> = { 1: 3, 2: 2, 3: 4, 4: 6, 5: 2, 6: 3, 7: 5, 8: 4 };
const demoCaddies: CaddieCard[] = [
  { caddie_id: 'c1', full_name: 'Dominick Russo', photo_url: null, rating: 5.0, loops: 186, caddie_since: '2024-05-04', bio: 'Former high school captain. Reads greens like a book.' },
  { caddie_id: 'c2', full_name: 'Maya Chen', photo_url: null, rating: 4.92, loops: 148, caddie_since: '2025-06-01', bio: 'Scratch golfer. Quiet, quick and always on time.' },
  { caddie_id: 'c3', full_name: 'Ryan Kelly', photo_url: null, rating: 4.85, loops: 61, caddie_since: '2025-08-15', bio: 'Knows every yardage at the west suburbs courses.' },
  { caddie_id: 'c4', full_name: 'Tommy Reilly', photo_url: null, rating: 4.7, loops: 22, caddie_since: '2026-03-20', bio: 'College golfer home for the summer.' },
  { caddie_id: 'c5', full_name: 'Chris Park', photo_url: null, rating: null, loops: 0, caddie_since: '2026-12-01', bio: 'New to Loopr. Excited to carry for you.' },
];
const demoCardFor: Record<number, CaddieCard> = {};
const demoRequested: Record<number, CaddieCard> = {};
const demoHolidays = ['2027-01-01', '2027-05-31', '2027-07-05', '2027-09-06', '2027-11-25'];
export const demoBookings: Booking[] = [];
let demoProfile: Profile = { id: 'demo', full_name: 'Demo Golfer', phone: '630-555-0100', photo_url: null, bio: null, role: 'owner',
  card_brand: 'visa', card_last4: '4242', payouts_ready: false };
export function saveDemoCard(brand: string, last4: string) { demoProfile = { ...demoProfile, card_brand: brand, card_last4: last4 }; }

export const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

// ---------- API ----------
export async function listCourses(): Promise<Course[]> {
  if (!supabase) return demoCourses;
  return must(await supabase.from('courses').select('id, name, town, green_fee_18, lat, lng').eq('active', true).order('name'));
}

export async function listHolidays(): Promise<string[]> {
  if (!supabase) return demoHolidays;
  const rows = must(await supabase.from('holidays').select('day'));
  return rows.map((r: { day: string }) => r.day);
}

export async function createBooking(b: NewBooking): Promise<Booking> {
  if (!supabase) {
    const course = demoCourses.find((c) => c.id === b.courseId)!;
    const wk = isWeekendOrHoliday(localDay(b.teeTime), demoHolidays);
    const p = b.service === 'forecaddie'
      ? forecaddiePrice(course.green_fee_18, b.holes, b.golfers, wk, b.outing)
      : caddiePrice(course.green_fee_18, b.holes, b.bag, wk, b.outing);
    const picked = b.caddieId ? demoCaddies.find((c) => c.caddie_id === b.caddieId) : undefined;
    const extra = picked ? demandAdd(picked.rating, picked.loops) : 0;
    const priced = withDemand(p, extra);
    const booking: Booking = {
      id: demoBookings.length + 1,
      course_id: b.courseId,
      tee_time: b.teeTime.toISOString(),
      holes: b.holes,
      bag: b.bag,
      outing: b.outing,
      service: b.service,
      golfers: b.service === 'forecaddie' ? b.golfers : b.bag === 'double' ? 2 : 1,
      status: 'open',
      caddie_id: null,
      base: p.base,
      weekend_add: p.weekendAdd,
      outing_add: p.outingAdd,
      demand_add: extra,
      requested_caddie: picked?.caddie_id ?? null,
      paid_at: null,
      rate: priced.rate,
      tip: 0,
      courses: { name: course.name },
      caddie: null,
    };
    if (picked) demoRequested[booking.id] = picked;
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
        p_service: b.service,
        p_golfers: b.golfers,
        p_caddie: b.caddieId ?? null,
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
      .select('*, courses(name), caddie:profiles!bookings_caddie_id_fkey(full_name), requested:profiles!bookings_requested_caddie_fkey(full_name), ratings(stars)')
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
    if (b) { b.tip = tip; b.ratings = { stars }; }
    return;
  }
  must(await supabase.rpc('finish_round', { p_booking: id, p_tip: tip, p_stars: stars, p_comment: comment ?? null }));
}

export async function getProfile(): Promise<Profile> {
  if (!supabase) return demoProfile;
  const { data: auth } = await supabase.auth.getUser();
  return must(await supabase.from('profiles').select('id, full_name, phone, photo_url, bio, role, card_brand, card_last4, payouts_ready').eq('id', auth.user?.id ?? '').single<Profile>());
}

export async function saveProfile(fields: { full_name?: string; phone?: string; bio?: string; photo_url?: string }): Promise<void> {
  if (!supabase) {
    demoProfile = { ...demoProfile, ...fields };
    return;
  }
  const { data: auth } = await supabase.auth.getUser();
  must(await supabase.from('profiles').update(fields).eq('id', auth.user?.id ?? ''));
}

const nextStatus: Partial<Record<BookingStatus, BookingStatus>> = {
  claimed: 'checked_in',
  checked_in: 'on_course',
  on_course: 'completed',
};

/** Demo only: a caddie accepts, or the round moves to its next step. */
export function demoAdvance(id: number) {
  const b = demoBookings.find((x) => x.id === id);
  if (!b) return;
  if (b.status === 'open') {
    const card = demoRequested[id] ?? demoCaddies[id % 3];
    demoCardFor[id] = card;
    b.status = 'claimed';
    b.caddie_id = card.caddie_id;
    b.caddie = { full_name: card.full_name };
  } else if (nextStatus[b.status]) b.status = nextStatus[b.status]!;
  listeners.get(id)?.forEach((fn) => fn({ ...b }));
}

const listeners = new Map<number, Set<(b: Booking) => void>>();

/** Calls back whenever this booking changes (a caddie accepts, checks in, finishes). Returns an unsubscribe. */
export function watchBooking(id: number, onChange: (b: Booking) => void): () => void {
  if (!supabase) {
    const set = listeners.get(id) ?? new Set();
    set.add(onChange);
    listeners.set(id, set);
    // Like Uber: in demo mode a caddie accepts a few seconds after you request.
    const t = setTimeout(() => {
      if (demoBookings.find((x) => x.id === id)?.status === 'open') demoAdvance(id);
    }, 4000);
    return () => { clearTimeout(t); set.delete(onChange); };
  }
  const client = supabase;
  const channel = client
    .channel(`booking-${id}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'bookings', filter: `id=eq.${id}` },
      (payload) => onChange(payload.new as Booking))
    .subscribe();
  return () => { client.removeChannel(channel); };
}

export function demoProfileNow() { return demoProfile; }

export async function getCaddieCard(bookingId: number): Promise<CaddieCard | null> {
  if (!supabase) return demoCardFor[bookingId] ?? null;
  const rows = must(await supabase.rpc('caddie_card', { p_booking: bookingId })) as CaddieCard[];
  return rows[0] ?? null;
}

export async function caddiesNearby(): Promise<Record<number, number>> {
  if (!supabase) return demoNearby;
  const rows = must(await supabase.rpc('caddies_per_course')) as { course_id: number; caddies: number }[];
  return Object.fromEntries(rows.map((r) => [r.course_id, r.caddies]));
}

/** Caddies free at this course around this tee time, highest rated first. */
export async function availableCaddies(courseId: number, teeTime: Date): Promise<AvailableCaddie[]> {
  if (!supabase) {
    return demoCaddies
      .map((c) => ({ caddie_id: c.caddie_id, full_name: c.full_name, photo_url: c.photo_url, bio: c.bio ?? null,
        rating: c.rating, loops: c.loops, demand_add: demandAdd(c.rating, c.loops) }))
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.loops - a.loops);
  }
  const rows = must(await supabase.rpc('available_caddies', { p_course: courseId, p_tee_time: teeTime.toISOString() })) as AvailableCaddie[];
  return rows.map((r) => ({ ...r, rating: r.rating == null ? null : Number(r.rating), demand_add: Number(r.demand_add) }));
}

/** Demo only: name of the caddie a booking was sent to. */
export function demoRequestedName(id: number) { return demoRequested[id]?.full_name ?? null; }
