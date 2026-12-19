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

## Pricing (server-side, `caddie_price` in the migration)
1. 18 holes: max($48, half the course's green fee).
2. 9 holes: max($30, half the 18-hole rate).
3. Double bag: 1.67x, rounded to 50 cents.
4. +$15 weekends and holidays; +$25 tournaments and outings.
5. Owners keep 25% of the rate; the caddie keeps 75% and all tips.

The price is locked onto each booking when it's made, and bookings can only be created through `create_booking`, so the apps can't set their own price.

## Running the database tests locally
```
createdb loopr_test
DB_URL=postgres://postgres@localhost/loopr_test supabase/tests/run.sh
```
Every row of the pricing test should say `ok`.
