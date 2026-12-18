#!/usr/bin/env bash
# Regenerates src/lib/database.types.ts from the local database.
set -euo pipefail
npx supabase gen types typescript --local 2>/dev/null | grep -v PostHog > src/lib/database.types.ts
