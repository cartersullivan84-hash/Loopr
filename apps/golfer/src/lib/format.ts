import type { Booking } from './api';

export const statusText: Record<Booking['status'], string> = {
  open: 'Finding your caddie',
  claimed: 'Caddie confirmed',
  checked_in: 'Caddie is at the first tee',
  on_course: 'On the course',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export function teeTimeText(iso: string) {
  return new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** "Single bag · 18 holes" or "Forecaddie · 4 golfers · 18 holes". */
export function serviceText(b: Pick<Booking, 'service' | 'bag' | 'golfers' | 'holes'>) {
  const what = b.service === 'forecaddie' ? `Forecaddie · ${b.golfers} golfer${b.golfers === 1 ? '' : 's'}` : b.bag === 'double' ? 'Double bag' : 'Single bag';
  return `${what} · ${b.holes} holes`;
}
