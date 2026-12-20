#!/usr/bin/env bash
# Builds the real (connected to Supabase) web version of the golfer app into dist-web/,
# ready to drag onto Netlify Drop or any static host. Uses the values in .env.
set -euo pipefail
cd "$(dirname "$0")/.."
EXPO_NO_TELEMETRY=1 npx expo export --platform web --output-dir dist-web
# Single-page app: send every address to index.html so links like /round/12 work on refresh.
printf '/*    /index.html   200\n' > dist-web/_redirects
echo "web build ready in dist-web"
