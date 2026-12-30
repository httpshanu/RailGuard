# RailGuard Production Readiness & Deployment Checklist

## 1. Secret Generation & Hygiene

- [ ] Generate fresh production secrets using `node scripts/generate-secrets.mjs` (uses `crypto.randomBytes(32).toString('hex')`).
- [ ] Never commit `.env` files, private keys, or generated secrets to git.
- [ ] Configure secrets exclusively in the hosting platform's encrypted environment store (Render / Vercel / GitHub Actions Secrets).

## 2. KMS / HSM Migration Guide (Replacing `KMS_PROVIDER=local`)

In development, `KMS_PROVIDER=local` encrypts Ed25519 private keys in PostgreSQL using AES-256-GCM with `KEY_ENCRYPTION_KEY`. For production railway deployment:

1. **Provision Hardware-Backed Key Custody:**
   - Use AWS KMS (asymmetric Ed25519 / ECC or envelope-encrypted KEK), GCP Cloud HSM, or an on-premise FIPS 140-3 Level 3 HSM.
2. **Envelope Encryption or Remote Signing:**
   - Option A (Envelope KEK): Replace `KEY_ENCRYPTION_KEY` env-var unwrapping with a KMS `Decrypt` call on startup/key-load, keeping plaintext DEKs in memory only with strict zeroization.
   - Option B (Remote HSM Sign): Keep Ed25519 private keys non-exportable inside the HSM and invoke HSM `Sign` during ticket issuance (`POST /api/v1/tickets`).
3. **Key Rotation & Revocation Drill:**
   - Rotate signing key via `POST /api/v1/admin/keys/rotate` (`kid` versioning).
   - Verify old tickets signed with prior active keys remain `VALID` (TEST_PLAN T9).
   - Revoke a compromised key via `POST /api/v1/admin/keys/:kid/revoke` and verify synced offline phones return `KEY_REVOKED` (TEST_PLAN T11).

## 3. Railway PRS / UTS Integration Steps

1. **Idempotent Ticket Issuance:**
   - Integrate PRS (Passenger Reservation System) and UTS (Unreserved Ticketing System) booking callbacks with `POST /api/v1/tickets` using deterministic `Idempotency-Key` headers (e.g., `prs-<pnr>-<issueAttempt>`).
2. **Checkpoint & Train Master Sync:**
   - Seed station and train checkpoint codes (`NDLS-ENTRY-01`, `DDN-ENTRY-01`, etc.) before enabling TTE devices.
3. **Cancellation Webhook:**
   - Wire PRS/UTS ticket cancellation events to `POST /api/v1/tickets/:id/cancel` so revoked/cancelled tickets propagate to TTE devices on next sync (TEST_PLAN T5).
4. **Rate Limits & Burst Capacity:**
   - Size API worker pool and PostgreSQL connection pool for peak chart-preparation and boarding windows; validate with `scripts/load-test.js` (`p95 < 800 ms` at 200 VUs).

## 4. DPDP Act (Digital Personal Data Protection Act, India) Compliance

- [ ] **Data Minimization:** QR payloads and scan logs store only journey-essential fields (serial, PNR/booking ref, passenger name, train/route/seat, validity window). No Aadhaar, phone number, or payment card data is stored in QR payloads.
- [ ] **Purpose Limitation & Access Control:** Enforce RBAC (`SUPER_ADMIN`, `OPERATOR`, `TTE`, `SECURITY_ADMIN`) and device approval (`APPROVED` vs `PENDING`/`BLOCKED`).
- [ ] **Retention & Automated Purge:** Keep `ENABLE_RETENTION_CRON=true` in production so expired ticket/scan PII is purged/anonymized per railway retention policy.
- [ ] **Auditability:** All key rotations, revocations, device blocks, alert resolutions, and cancellations are recorded in immutable audit logs.
- [ ] **Transport & Storage Encryption:** Enforce TLS 1.2+ (`sslmode=verify-full` for PostgreSQL, HTTPS for API and web) and AES-256-GCM / KMS encryption at rest.

## 5. Always-On Deployment Steps (Render + Vercel + Managed Postgres)

### A. Database (Neon / Supabase PostgreSQL)
- [ ] Provision production PostgreSQL with `sslmode=verify-full`.
- [ ] Apply schema migrations from `database/` and verify connectivity.

### B. Backend API (`render.yaml` -> Render)
- [ ] Connect repository to Render Blueprint (`render.yaml`).
- [ ] Confirm `plan: starter` (always-on, no cold starts) and `healthCheckPath: /api/v1/health`.
- [ ] Set `sync: false` secrets in Render Dashboard: `DATABASE_URL`, `KEY_ENCRYPTION_KEY`, `JWT_SECRET`, `CORS_ORIGINS` (set to the production Vercel web origin).
- [ ] Verify `GET https://<api-domain>/api/v1/health` returns `200 OK`.

### C. Web Console (`apps/web/vercel.json` -> Vercel)
- [ ] Deploy `apps/web` to Vercel with root directory `apps/web`, build command `npm run build`, output directory `dist`.
- [ ] Set `VITE_API_URL=https://<api-domain>/api/v1`.
- [ ] Verify SPA routing (`/dashboard`, `/tickets`, `/alerts`, `/devices`, `/keys`, `/users`) and security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`).

### D. Post-Deploy Verification
- [ ] Run `npx playwright test` against `E2E_BASE_URL` (or mocked CI run).
- [ ] Run `k6 run` (`scripts/load-test.js`) against staging/test environment with raised rate limits and record `p50`, `p95`, and error rate.
- [ ] Complete `docs/PRINT_TRIALS.md` on two physical Android phones before go-live.
