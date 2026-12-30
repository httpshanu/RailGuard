# RailGuard: Architecture and Deployment

Version 1.0 · 30 December 2026

## 1. Components
```mermaid
flowchart TD
  W[React web] -->|HTTPS| A[Express API]
  M[Flutter TTE app + SQLite] -->|HTTPS| A
  A --> D[(Supabase PostgreSQL and Auth)]
  A --> K[Signing service]
  A --> P[QR and PDF service]
  P --> T[Printed ticket]
  T -->|camera| M
```

## 2. Ticket issue
```mermaid
sequenceDiagram
  Operator->>API: POST /tickets
  API->>API: Validate, canonicalise, sign
  API->>DB: Store ticket and signature
  API-->>Operator: Ticket ID and QR
  Operator->>API: GET /tickets/{id}/pdf
  API-->>Operator: PDF
```

## 3. Offline scan and sync
```mermaid
sequenceDiagram
  TTE->>App: Scan QR
  App->>App: Verify signature, dates, revocation, local use
  App->>SQLite: Save event as PENDING
  App-->>TTE: Offline result
  Note over App,API: Network returns
  App->>API: POST /verify/sync
  API->>DB: Ignore known event IDs, apply rules
  API-->>App: Per-event outcome, alerts
  App->>API: GET /keys/public and /revocations
```

## 4. Repository
```text
railguard/
  apps/web/       React app
  apps/mobile/    Flutter app
  backend/src/    controllers, routes, services, middleware, crypto, validators
  database/       migrations, seeds
  docs/
  scripts/
  .env.example
```

## 5. Environment variables
| Name | Where |
|---|---|
| DATABASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY | Backend |
| SUPABASE_SERVICE_ROLE_KEY, KEY_ENCRYPTION_KEY | Backend secrets only |
| CORS_ORIGINS | Backend |
| VITE_API_URL | Web |

## 6. Deployment
1. Create a Supabase project and run `001_init.sql`.
2. Deploy the backend to Render; set secrets; check `/api/v1/health`.
3. Run the seed script for the first admin, roles and signing key.
4. Deploy the web app to Vercel with `VITE_API_URL`.
5. Build the APK with `flutter build apk --release --dart-define=API_URL=...`.

Never commit `.env` files or keys. Current provider key names may differ; follow the Supabase dashboard.
