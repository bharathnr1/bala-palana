# 05 — Environments and Operations

## Environments

| Env | App | Database / Auth / Storage | Data |
|---|---|---|---|
| Local | `pnpm dev` | Supabase CLI local stack (`supabase start`, needs Docker) | `scripts/seed-demo.ts` fake data |
| Preview | Vercel preview deploy per PR | Supabase project **`bala-palana-preview`** (separate from production, D30); migrated manually, never by the Vercel build | Fake demo data, seeded manually |
| Production | Vercel production (`main`) → https://bala-palana.vercel.app | Supabase project **`bala-palana`** | Real data, **only after the go-live gate** ([roadmap](../roadmap.md#gate-before-real-data)) |

**No real child data anywhere until the open questions on consent are resolved** ([open-questions](../open-questions.md)).

**Function region.** The app's serverless functions run in `sin1` ([vercel.json](../../vercel.json)) because the Supabase project is hosted in `ap-southeast-1`. Keep the two together: a function in another region pays a full network round trip per query (~60–70 ms measured), which adds seconds to every screen. If the project ever moves region, change `vercel.json` in the same change. The design assumes the data lives in India; see [open-questions](../open-questions.md).

## Environment variables

Validated at startup by `src/lib/env.ts` (Zod).

| Variable | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Vercel, local | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Vercel, local | Public (publishable) key, used for Auth only |
| `SUPABASE_SERVICE_ROLE_KEY` | Vercel, Actions | Server-only secret key (`sb_secret_…`): creating sign-in accounts and Storage signed URLs |
| `DATABASE_URL` | Vercel, local | Transaction pooler (port 6543), runtime queries |
| `DIRECT_URL` | Vercel, Actions | Session pooler (port 5432), migrations and `pg_dump` (Supabase's direct host is IPv6-only, and GitHub runners lack IPv6) |
| `APP_URL` | Vercel | Absolute URL for auth redirects |
| `BOOTSTRAP_ADMIN_EMAIL` | Vercel | First admin |
| `AUTH_MODE` | local / CI only | `test` enables test sign-in; forbidden on any Vercel deployment |
| `BACKUP_AGE_PUBLIC_KEY` | Actions | Encrypts backups ([age](https://age-encryption.org) public key) |

A `.env.example` lists them all. Secrets never go in the repo.

## Human setup (one-time)

These need a person with the accounts. They are the **H** tasks in [tasks/H.md](../../tasks/H.md); the ones marked *M9* are done at the end, before go-live.

1. The **public** code repo `bharathnr1/bala-palana` with branch protection on `main`. Personal account only.
2. One Supabase project **`bala-palana`** on the free plan (D30). *M9:* a second free project **`bala-palana-preview`** for previews (D30). Apply item 3's settings and a bootstrap admin to both projects, and migrations + `pnpm seed:demo` to the preview project whenever the schema changes. The nightly keep-alive covers production only; resume a paused preview project from the Supabase dashboard.
3. Supabase settings:
   - *Auth → Sign In / Providers*: Email provider on, **"Allow new users to sign up" off** (accounts are created by the admin, D3).
   - *Auth → URL configuration*: Site URL `https://bala-palana.vercel.app`; redirect URLs `https://bala-palana.vercel.app/**` and the Vercel preview pattern `https://bala-palana-*.vercel.app/**`.
   - *API settings*: remove `public` from the Data API's exposed schemas.
   - *Authentication → Users → Add user*: create the bootstrap admin (email + password, auto-confirm).
4. A Vercel project linked to the repo (Hobby plan); env vars for Production point at **`bala-palana`** and for Preview at **`bala-palana-preview`** (D30); Vercel Authentication on for preview deployments.
5. *M9:* a Google Cloud OAuth client → Supabase Google provider.
6. *M9:* a school Gmail account with 2-step verification + app password → Supabase *Auth → SMTP*. Set *Auth → Email → Email OTP expiration* to 600 seconds, matching `OTP_EXPIRY_SECONDS` in `src/lib/auth-constants.ts`.
7. *M9:* the private ops repo `bharathnr1/bala-palana-ops` and its Actions secrets (`DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BACKUP_AGE_PUBLIC_KEY`). The public repo holds no production secrets; its CI uses a throwaway Postgres container only.
8. *M9:* an `age` key pair: the public key goes into the ops-repo secrets; the **private key is kept offline** (password manager + printed copy).
9. *M9:* reset the database password (it was shared in a chat during setup) and update `DATABASE_URL` / `DIRECT_URL` everywhere.

## CI (`.github/workflows/ci.yml`)

On every PR and on push to `main`:

1. `pnpm install --frozen-lockfile`
2. `pnpm lint` · `pnpm typecheck`
3. `pnpm test` (Vitest unit)
4. `pnpm test:db`: a Postgres service container (same major version as Supabase), apply all migrations, run DB tests
5. `pnpm build` (with `AUTH_MODE=test` and dummy env)
6. `pnpm e2e`: Playwright, Pixel 7 viewport, against `next start` and the service-container DB, with `AUTH_MODE=test`

Target: under 10 minutes. Cache the pnpm store and Playwright browsers.

## Deploys <a id="deploys"></a>

- Vercel Git integration: a PR gets a preview deploy; merging to `main` deploys production. Production uses `bala-palana`; previews use the separate `bala-palana-preview` project (D30), so a preview cannot read production data.
- The Vercel project uses the Next.js framework preset, which auto-detects the `vercel-build` script in `package.json`. That script runs `pnpm db:migrate` **only when `VERCEL_ENV=production`** and a drizzle config and `DIRECT_URL` exist, then `next build`. Preview builds never migrate, so an unmerged PR can't change the production database. Migrations must be backward compatible ([02-schema](02-schema.md#migration-rules)), because a preview built from an older branch may still be running against the newer schema. Apply migrations and `pnpm seed:demo` to `bala-palana-preview` manually when the schema changes.
- Rollback: Vercel "Promote previous deployment" (instant). Database changes are fixed forward with a new migration.

## Nightly job (`bala-palana-ops/.github/workflows/nightly.yml`, D14, D29) <a id="nightly-job"></a>

Built in milestone **M9**, before go-live; until then, resume a paused Supabase project from its dashboard. The workflow lives in the private ops repo. It checks out the public repo and runs the scripts in `jobs/`. Scripts print counts and ids only, never names, notes or transcripts.

Cron `30 20 * * *` (02:00 IST), plus manual `workflow_dispatch`. It runs these steps in sequence and fails loudly; GitHub emails the repo owner on failure.

| Step | What |
|---|---|
| Backup | `pg_dump --format=custom` via `DIRECT_URL` with a matching client version (Docker `postgres:<major>`) → `age -r $BACKUP_AGE_PUBLIC_KEY` → upload as an artifact `backup-YYYY-MM-DD` with `retention-days: 30` |
| Keep-alive | `select 1` + one Storage list call (prevents the free-tier pause) |
| Transcribe | `jobs/transcribe.py`: `feedback` rows with `transcript is null` → download audio (service role) → faster-whisper `small`, `int8`, CPU, language auto → update `transcript`, `transcribed_at` |
| Audio retention | Delete audio older than `feedback_audio_retention_days` after transcription; set `audio_deleted_at` |
| Storage check | Sum bucket sizes; if above 70% of 1 GB, open (or update) a GitHub issue "Storage above 70%" |

## Restore runbook

1. Download the `backup-YYYY-MM-DD` artifact from the nightly workflow run.
2. `age -d -i <private-key> backup.dump.age > backup.dump`
3. Restore into a **local** Postgres first (`docker run postgres:<major>`): `pg_restore --clean --if-exists --no-owner -d "$LOCAL_URL" backup.dump`
4. Verify (child count, latest entry date), then restore into the Supabase project only if needed.

Storage files aren't in `pg_dump`. Documents can be re-uploaded from the paper originals; photos are low-risk. Revisit if the gurukula needs file backups.

## Restore drill log

| Date | Backup | Restored into | Verification | Result |
|---|---|---|---|---|
| 2026-12-02 | `backup-2026-12-02.dump.age` from `jobs/backup.sh` against a local Postgres 17 with demo data | A fresh local Postgres 17, `pg_restore --clean --if-exists --no-owner` | Source and restored match: child 120, entry 395, latest entry `2026-12-01 08:36:21.439+00`, app_user 4, lookup 107, audit_log 2055 | Pass |

This was a local dress rehearsal of the scripts. The first drill from an ops-repo artifact is still to run once H6 (age key) and H7 (ops repo) exist; append it here.

## Go-live data wipe (M9-05)

Run **after a fresh backup** and before any real data goes in. It removes the demo rows created by `seed-demo`; it keeps lookups, settings, the bootstrap admin and any staff account that is not one of the four demo users.

1. Dry run (prints counts only):
   `BOOTSTRAP_ADMIN_EMAIL=<bootstrap> DATABASE_URL=<production> pnpm wipe:demo`
2. Delete:
   `BOOTSTRAP_ADMIN_EMAIL=<bootstrap> DATABASE_URL=<production> pnpm wipe:demo -- --confirm`

The script refuses to run if the bootstrap admin is missing. A DB test fails if a new table is added without being listed in `WIPE_TABLES` or `KEEP_TABLES`.

The script removes `app_user` rows only. If a demo email was given a password in the Supabase dashboard, delete that user under *Authentication → Users* too; the leftover auth credential cannot sign in without an `app_user` row, but it should not survive go-live.

## Monitoring (free)

- Vercel runtime logs and its built-in analytics (Hobby).
- Nightly workflow status + the auto-created storage issue.
- Supabase dashboard: database size, auth users, storage usage.
