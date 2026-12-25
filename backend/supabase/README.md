# O Code — Strict Zero Data Retention (ZDR) Supabase Backend

This directory contains the complete, stateless Supabase backend for **O Code** (`project_id: "o-code-zdr"`), engineered around a **Strict Zero Data Retention** policy.

## Zero Data Retention Policy

| Data Category | Stored? | Handling |
| --- | --- | --- |
| Telemetry / Usage Analytics | **No** | `[analytics] enabled = false`; no telemetry endpoints or tables. |
| Crash Dumps | **No** | Crash reporting disabled; no upload endpoint or bucket. |
| Prompts / Chat History | **No** | Never transmitted to or stored by this backend. |
| Source Code / Content | **No** | Never transmitted to or stored by this backend. |
| IP Addresses / User-Agent | **No** | Ignored and stripped by `sanitizeInboundRequest`; never logged. |
| Machine IDs / Device IDs | **No** | Ignored and stripped; no identifier columns exist. |
| User Accounts / Sessions | **No** | `[auth] enabled = false`; `auth-ephemeral` verifies JWTs in memory only. |
| Extension Lists | **No** | Extensions use Open VSX directly; only auto-update policy metadata is served. |
| Public Release Metadata | Public only | `public.release_channels` holds public version strings and installer URLs; zero user/client rows. |

Every Edge Function response enforces these HTTP headers:

- `X-OCode-ZDR: strict-zero-data-retention`
- `Cache-Control: no-store, no-cache, must-revalidate, private`
- `Pragma: no-cache`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`

No Edge Function calls `console.log`, writes to the database, or touches persistent storage. Edge requests run under `policy = "oneshot"` so each request executes in an ephemeral worker.

## Architecture

```text
O Code Desktop (VS Code 1.152.0)
  │
  ├─ ZDR Client Headers: X-OCode-ZDR, DNT: 1, Sec-GPC: 1 (no machine/telemetry IDs)
  │
  ├─ GET /functions/v1/health             → stateless liveness + ZDR confirmation
  ├─ GET /functions/v1/zdr-attestation    → machine-readable ZDR attestation JSON
  ├─ GET /functions/v1/updates            → in-memory GitHub Releases manifest
  ├─ GET /functions/v1/updates/extensions-policy → Open VSX auto-update policy
  └─ POST/GET /functions/v1/auth-ephemeral → in-memory Web Crypto JWT verification
  │
  ▼
Supabase PostgreSQL (public schema)
  └─ public.release_channels              → public release metadata ONLY (RLS SELECT-only)
       ├─ public.verify_zdr_compliance()  → JSONB zero-retention compliance proof
       └─ trg_enforce_zdr_schema_guard    → event trigger blocking extra/PII tables
```

## Endpoints

| Endpoint | Auth (`verify_jwt`) | Method | Description |
| --- | --- | --- | --- |
| `/functions/v1/health` | Public (`false`) | `GET`, `HEAD`, `OPTIONS` | Returns `status`, `product: "O Code"`, `policy: "strict-zero-data-retention"`, `dataStored: false`, `telemetryAccepted: false`, and `timestamp`. |
| `/functions/v1/updates` | Public (`false`) | `GET`, `HEAD`, `OPTIONS` | Query `?platform=win32-x64\|darwin-arm64\|darwin-x64\|linux-x64&version=1.152.0`. Queries `api.github.com/repos/egemenkrdsek-boop/O-Code/releases/latest` in memory and returns VS Code-compatible fields: `url`, `name`, `version`, `productVersion`, `sha256hash`, `zdr: true`. Never stores or logs client data. |
| `/functions/v1/updates/extensions-policy` | Public (`false`) | `GET`, `HEAD`, `OPTIONS` | Confirms Open VSX gallery (`open-vsx.org`) and automatic extension update readiness without storing installed extension lists. |
| `/functions/v1/zdr-attestation` | Public (`false`) | `GET`, `HEAD`, `OPTIONS` | Machine-readable Zero Data Retention attestation detailing disabled telemetry, crash uploads, prompt/code retention, analytics, IP logging, plus ephemeral in-memory processing and Open VSX compatibility. |
| `/functions/v1/auth-ephemeral` | Ephemeral JWT (`true`) | `GET`, `POST`, `OPTIONS` | Verifies short-lived HS256 JWTs using Web Crypto (in memory). Accepts `Authorization: Bearer <jwt>` or POST `{ "token": "<jwt>" }`. Returns only `valid`, `expiresAt`, and ZDR flags — never echoes claims/PII, never logs tokens, never creates sessions or database rows. Requires `SUPABASE_JWT_SECRET` (or `JWT_SECRET`) in Edge Function secrets. |

## Database Layer Guarantees

Migration: [`migrations/0001_zero_data_retention.sql`](./migrations/0001_zero_data_retention.sql)

1. **Single public metadata table** — `public.release_channels` stores only `id`, `channel`, `platform`, `version`, `product_version`, `download_url`, `sha256hash`, `release_notes_url`, `is_active`, and `published_at`. No user/client/session/telemetry columns exist.
2. **Row-Level Security** — enabled and forced. `anon` and `authenticated` receive only `SELECT`; `INSERT`, `UPDATE`, and `DELETE` are revoked and blocked by restrictive deny policies.
3. **Verifiable compliance function** — callable via PostgREST RPC or SQL:

```sql
select public.verify_zdr_compliance();
```

Expected output:

```json
{
  "policy": "strict-zero-data-retention",
  "user_data_tables_count": 0,
  "telemetry_tables_count": 0,
  "pii_columns_detected": 0,
  "compliant": true,
  "release_metadata_tables_count": 1,
  "allowed_public_tables": ["public.release_channels"]
}
```

4. **Schema guardrail event trigger** — `trg_enforce_zdr_schema_guard` executes `public.enforce_zdr_schema_guard()` on `CREATE TABLE` / `ALTER TABLE`. Attempting to create any additional table in `public` (for example, a telemetry, analytics, logging, crash, prompt, or user table) raises a `ZDR violation` exception. Attempting to add PII/user-content columns to `release_channels` is also blocked.

> Populating `public.release_channels` is optional and should only ever contain private-free public release metadata, inserted exclusively with server-side credentials (`service_role`), never from clients.

## Project Configuration

[`config.toml`](./config.toml) sets:

- `project_id = "o-code-zdr"`
- `[analytics] enabled = false`
- `[auth] enabled = false`, `[storage] enabled = false`, `[realtime] enabled = false`
- `[edge_runtime] policy = "oneshot"`
- Per-endpoint JWT verification:
  - `health`, `updates`, `zdr-attestation` → `verify_jwt = false`
  - `auth-ephemeral` → `verify_jwt = true`

Validate locally at any time:

```bash
cd backend
npx supabase config validate
```

## Testing

Run the automated Zero Data Retention test suite with Node 24:

```bash
/opt/nvm/versions/node/v24.23.0/bin/node --experimental-strip-types --test backend/supabase/tests/zdr.test.ts
```

The suite verifies:

- ZDR headers and no-store cache controls on every endpoint
- Stripping of IP, `User-Agent`, machine ID, cookies, and unknown query params
- Stateless health, ZDR attestation, update manifest, and extension policy responses
- GitHub Releases asset selection (`win32-x64`, `darwin-arm64`, `darwin-x64`, `linux-x64`)
- In-memory Web Crypto JWT verification (valid, expired, forged, malformed, unsupported algorithm)
- Zero `console.log` calls and zero database writes in all Edge Functions
- SQL migration RLS, compliance function, schema guardrail, and single-table constraint
- Browser-safe O Code desktop client helpers (`ocodeBackend.ts`)

## Deployment

### Option A — Supabase CLI (One-Command Flow)

Provision or open a Supabase project, then from `backend/` run the complete deploy in one command:

```bash
cd backend
npx supabase login
npx supabase secrets set SUPABASE_JWT_SECRET=<your-project-jwt-secret>
npx supabase link --project-ref <your-project-ref> && npx supabase db push && npx supabase functions deploy health updates zdr-attestation auth-ephemeral
```

Never commit `<your-project-ref>` secrets, `SUPABASE_SERVICE_ROLE_KEY`, JWT secrets, or access tokens. Use environment variables or your shell's secret store.

> **Non-interactive note:** `supabase login` and `supabase link` may require a browser session or `SUPABASE_ACCESS_TOKEN`. If no Supabase project is linked yet, run the commands above once interactive/API access is available. `config.toml` is already validated (`supabase config validate` → `valid: true`).

### Option B — Vercel Marketplace

If provisioning Supabase through Vercel Marketplace:

```bash
npx vercel install supabase
# or: npx vercel integration add supabase
```

The Marketplace flow opens a browser for terms/authorization and injects Supabase project environment variables. Then run the Supabase CLI link + deploy command from Option A with the resulting project ref. `VERCEL_TOKEN` can authenticate the Vercel CLI, but accepting Marketplace terms and creating a Supabase resource requires interactive browser consent.

## O Code Desktop Integration

Configure in VS Code settings (Settings UI → **O Code**):

- `ocode.backend.supabaseUrl` — optional project URL, e.g. `https://your-project.supabase.co`
- `ocode.backend.supabaseAnonKey` — optional **anon** key to call stateless `health` / `updates` Edge Functions. Never use a `service_role` key here.
- `ocode.privacy.zeroDataRetention` — read-only enforced `true` guarantee.

Commands available in the Command Palette:

- **O Code: Show Zero Data Retention Policy**
- **O Code: Check Backend Status**
- **O Code: Check for Extension and App Updates**

The status bar displays a black/white **Zero Data Retention** shield entry that opens the policy summary. If no backend URL is configured, all features operate in local-only zero-retention mode. The desktop client sends `X-OCode-ZDR: strict-zero-data-retention`, `DNT: 1`, and `Sec-GPC: 1` on every request and strips machine/telemetry identifiers.

## Minimal Log Retention Checklist (Supabase Dashboard)

1. Set Edge Function / API / Postgres log retention to the minimum allowed by your plan.
2. Keep **Analytics** disabled (already enforced in `config.toml`).
3. Keep **Auth**, **Storage**, and **Realtime** disabled (already enforced in `config.toml`).
4. Never enable request body logging or verbose debug logging on Edge Functions.
5. Run `select public.verify_zdr_compliance();` after any migration to prove compliance.
