#!/usr/bin/env bash
# Builds the demo-mode web preview into dist-preview/ with relative paths,
# so it can be hosted inside another page (for example a claude.ai artifact).
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist-preview
EXPO_PUBLIC_SUPABASE_URL= EXPO_PUBLIC_SUPABASE_ANON_KEY= WEB_PREVIEW=1 EXPO_NO_TELEMETRY=1 \
  npx expo export --platform web --output-dir dist-preview
node scripts/relativize-preview.js dist-preview
