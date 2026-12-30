# RailGuard GSD Roadmap

## Phase 1: Repository & Database Foundation (In Progress)
- Monorepo workspaces (`backend`, `apps/web`), `apps/mobile` Flutter project
- PostgreSQL / Supabase schema `001_init.sql` & `seed.sql`

## Phase 2: Backend Crypto, API & Verification Engine
- Ed25519 signing/verification (`RG1`, `RGREV1`, AES-256-GCM key vault, RFC 8032 test vector)
- Express + TypeScript API matching `API_SPEC.yaml`
- PDF generator (A4 + 80mm thermal with guilloche background)
- Transactional verification & offline sync engine with duplicate/fraud rules
- Vitest + Supertest suite covering T1-T18

## Phase 3: React Operations Web Dashboard
- IBM Plex Sans/Mono, railway signal palette (`#0B2545`, `#F5F7FA`, `#B3261E`, `#1B6E43`, `#F2A900`)
- Login, Dashboard, Tickets, Generate, Ticket Detail/PDF/Cancel, Alerts, Devices, Keys, Users

## Phase 4: Flutter TTE Android App
- Offline-first SQLite store (`sqflite`), Ed25519 verification (`cryptography` package)
- RFC 8032 test vector in `flutter_test`
- Home, QR Scanner, Result (railway signal), History, Pending Sync, Device Info & Settings

## Phase 5: Integration & Verification
- Run all automated tests, typechecks, and production builds
