# Kinaura

The AI operating layer for a physio clinic's patient pathway. Patients text, WhatsApp, email or call the
clinic about a flare-up; **Kina** (Claude) triages it, asks only what's missing, drafts a briefing and an
interim plan; a physio reviews it with Kina and approves; the patient gets a clinic-branded plan link and the
soonest review slot from Nookal; Kina checks in a few days later and only bothers the physio if it's not improving.

No app and no forms for patients. White-label: patients only ever see the clinic's brand. B2B: patients are never charged.

## What's in this first version

| Area | Status |
|---|---|
| Staff web app (login, briefings queue, case view with Kina review chat, direct plan editing, approve & send, patients, log a call, settings) | Built |
| Patient plan page (`/p/<token>`, clinic-branded, "Powered by Kinaura") | Built |
| Kina on Claude (`claude-opus-5-5`, structured outputs, server-side refusal fallback) | Built; **not yet run against the live API** (no key in the dev environment). Runs as a scripted mock without `ANTHROPIC_API_KEY` |
| Deterministic red-flag screen before any AI call, escalation to staff / 000 | Built, needs clinical sign-off on the list (`src/lib/kina/redflags.ts`) |
| Nookal adapter (patient sync, history, availability, booking, treatment note write-back) | Mock built and tested; live adapter written to the v2 docs, **untested** until we have CPS's API key (`npm run nookal:check`) |
| SMS + WhatsApp (Twilio), email (Postmark), voice (Vapi transcripts) | Mock + live adapters and webhooks built; live untested until accounts exist |
| Slot re-check on YES (Nookal can't hold slots) | Built and tested |
| Day-N check-ins (cron) | Built and tested |
| Simulator (be the patient on any channel; demo "slot taken" and check-ins) | Built |

## Run locally

```bash
cp .env.example .env          # defaults work with a local Postgres
npm install
npm run db:migrate
npm run db:seed               # CPS demo clinic, made-up staff and patients
npm run dev
```

Open http://localhost:3000, sign in as `alex@demo.kinaura.ai` / `kinaura-demo` (physio) or `jess@demo.kinaura.ai` (reception),
then go to **Simulator**, pick Emma and text: *"Hi, my right knee is playing up again after a long run on the weekend"*.

Tests (pathway end to end against a real Postgres, mock Kina and mock Nookal): `npm test` (uses `kinaura_test` database; set `TEST_DATABASE_URL` to change).

## Architecture

- **Next.js 16** (App Router, server actions) + **Postgres** via Drizzle. Deploys to Vercel (`syd1`), any Postgres (Neon/Supabase in Sydney).
- `src/lib/pathway/inbound.ts` is the heart: every message from any channel → store → red-flag screen → route by case state → Kina.
- `src/lib/kina/` Kina engine interface, Claude implementation, scripted mock, prompts.
- `src/lib/adapters/` PMS (Nookal), messaging (Twilio), email (Postmark). Each has a mock; switch with `PMS_MODE`, `MESSAGING_MODE`, `EMAIL_MODE`.
- Mock Nookal keeps its state in `mock_pms_*` tables so it behaves across serverless invocations.
- Webhooks: `/api/webhooks/twilio`, `/api/webhooks/email?key=…`, `/api/webhooks/voice`. Crons: `/api/cron/checkins` (hourly), `/api/cron/sync` (15 min).

Case states: `intake → awaiting_review → plan_sent → booked → monitoring → closed`, with `escalated` (red flag) and `needs_attention` (Kina handed to a person) from anywhere.

## Going live checklist

1. **Hosting**: Vercel project + Postgres in Sydney (Neon via the Vercel Marketplace sets `DATABASE_URL`). Set env vars from `.env.example`. The build runs migrations (`scripts/vercel-build.sh`) and seeds demo data when `SEED_DEMO=true`. Crons in `vercel.json` are daily (10am Sydney check-ins, 3am sync) because Vercel Hobby only allows daily jobs; on Pro, make check-ins hourly and sync every 15 minutes.
2. **Kina**: set `ANTHROPIC_API_KEY`. Run the simulator flows and check tone, safety and plan quality with a physio.
3. **Nookal**: CPS admin creates an API key (Practice > Setup > API Keys), run `npm run nookal:check`, fix any field mappings, set `PMS_MODE=live`. Ask Nookal about API v3.
4. **SMS/WhatsApp**: Twilio account, AU number (needs regulatory bundle), set webhook to `/api/webhooks/twilio`, `MESSAGING_MODE=live`. WhatsApp needs a Meta-approved sender.
5. **Email**: Postmark server + inbound stream; reception inbox forwards to it; webhook `/api/webhooks/email?key=INBOUND_WEBHOOK_SECRET`; `EMAIL_MODE=live`.
6. **Voice**: see `docs/voice.md`.
7. **Clinical and legal**: physio sign-off on red flags and Kina's prompts; patient consent wording for SMS/recording; Privacy Act / APP data handling (data stays in AU region); TGA software-as-medical-device check; Anthropic data-retention settings for health data.
8. Turn off demo logins on the login page with `SHOW_DEMO_LOGINS=false` and create real staff accounts.

## Safety design

- Red-flag regexes run before any model call; emergencies get a fixed message (000 / ED) and a staff escalation.
- Kina never sends a plan the physio hasn't approved; on its own it only asks questions and gives general holding advice.
- If Kina errors or declines, the case goes to `needs_attention` and the patient is told a person will reply.
- Every Kina and staff action is in `audit_log`.
- Seed data is made up; phone numbers are from ACMA's fictitious ranges. Never load real patient data into a dev database.
