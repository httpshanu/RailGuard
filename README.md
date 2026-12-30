# RailGuard

Prototype railway ticket anti-counterfeit and verification platform (Challenge IC0000000192).

Each printed ticket carries an Ed25519-signed QR payload (`RG1.<base64url(payload)>.<base64url(signature)>`) that can be verified both online and offline, with duplicate/recheck detection, signed revocation lists (`RGREV1`), and tamper-evident printouts.

## Repository Structure

```text
RailGuard/
├── apps/
│   ├── web/               # React + Vite + Tailwind CSS operations dashboard
│   └── mobile/            # Flutter Android TTE scanner app (SQLite offline queue + Ed25519)
├── backend/
│   ├── src/
│   │   ├── crypto/        # Ed25519 signing/verification & AES-256-GCM key vault
│   │   ├── db/            # PostgreSQL (pg) & InMemory repositories + seed script
│   │   ├── middleware/    # JWT auth & RBAC
│   │   └── services/      # Verification rules, PDF generator (A4 / 80mm), masking
│   └── tests/             # Vitest + Supertest suite (RFC 8032 vector & T1–T18)
├── brain/                 # Architecture, PRD, SRS, Crypto, API, DB, Threat Model, UI/UX specs
├── database/
│   ├── migrations/        # 001_init.sql (Supabase) & 001_neon_init.sql (Neon/PostgreSQL)
│   └── seeds/             # seed.sql (default checkpoints)
├── .env.example
└── package.json
```

## Quick Start

1. **Configure environment**
   ```bash
   cp .env.example .env
   ```
   Set `DATABASE_URL` (PostgreSQL / Neon / Supabase), `KEY_ENCRYPTION_KEY` (64 hex chars / 32 bytes), and `JWT_SECRET`. If `DATABASE_URL` is omitted in development, the backend falls back to `InMemoryRepository`.

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Initialize & seed PostgreSQL** (when using `DATABASE_URL`)
   - Run `database/migrations/001_neon_init.sql` (or `001_init.sql` on Supabase), followed by `database/migrations/002_prod_hardening.sql`.
   - Seed initial checkpoints, signing key, and dev users:
     ```bash
     npm exec --workspace=backend -- tsx src/db/seed.ts
     ```

4. **Run development servers**
   ```bash
   npm run dev
   ```
   - Backend API: `http://localhost:4000/api/v1`
   - Web Dashboard: `http://localhost:5173`

5. **Verify (Typecheck, Tests, Build)**
   ```bash
   npm run lint
   npm test
   npm run build
   ```
   For the Flutter mobile app:
   ```bash
   cd apps/mobile && flutter pub get && flutter test
   ```
