# Loopr

Book a caddie at public golf courses in Chicago's west suburbs. Two apps on one backend, DoorDash-style:

- **Golfer app**: pick a course and tee time, 9 or 18 holes, single or double bag, pay, tip and rate.
- **Caddie app**: apply, pass Test 1 (rules) and Test 2 (skills), get approved, then claim open loops.
- **Website**: golfer booking, "Become a caddie", and an owner admin page.

## Stack
- **Supabase** (Postgres, logins, row-level security, realtime): `supabase/`
- **Expo / React Native** for both phone apps: golfer app in `apps/golfer` (caddie app next)
- **Next.js** for the website and owner admin (coming)
- **Stripe Connect Express** to pay caddies 75% of the rate plus 100% of tips

## Pricing (server-side, `loop_price`; Carter, 2026-12-20)
Every price is a percent of the tee time (the course's green fee per golfer). No minimums.
1. Single bag: 73% of the tee time. Double bag: 110%.
2. Forecaddie: 40% for 1 golfer, plus 12% of the tee time for each extra golfer (52%, 64%, 76%).
3. 9 holes uses half the 18-hole green fee as the tee time.
4. +$15 weekends and holidays; +$25 tournaments and outings.
5. Owners keep 25% of the rate; the caddie keeps 75% and all tips.

The price is locked onto each booking when it's made, and bookings can only be created through `create_booking`, so the apps can't set their own price.

## Running the database tests locally
```
createdb loopr_test
DB_URL=postgres://postgres@localhost/loopr_test supabase/tests/run.sh
```
Every row of the pricing test should say `ok`.
