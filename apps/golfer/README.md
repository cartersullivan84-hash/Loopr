# Loopr golfer app

Expo (React Native) app for golfers: sign up, pick a course, choose day, tee time, 9/18 holes, single/double bag, see the price, request a caddie, then tip and rate after the round.

## Run it
```
cd apps/golfer
npm install
npx expo start          # scan the QR code with Expo Go on your phone, or press w for web
```
Without Supabase keys the app runs in **demo mode** with sample courses, and buttons on a round let you pretend a caddie accepted and finished.

To use the real backend, copy `.env.example` to `.env` and fill in the Supabase Project URL and anon key.

## Checks
```
npm run typecheck
npm test               # pricing rules, same cases as supabase/tests/pricing_test.sql
```
