#!/usr/bin/env bash
# Vercel build: migrate the database, optionally seed demo data, then build.
set -euo pipefail
npx drizzle-kit migrate
if [ "${SEED_DEMO:-false}" = "true" ]; then
  npx tsx src/db/seed.ts   # no-op if a clinic already exists
fi
npx next build
