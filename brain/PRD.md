# RailGuard: Product Requirements Document

Challenge IC0000000192 · Version 1.0 · 30 December 2026 · Owner: Shanu

Related: [SRS](SRS.md) · [UI/UX](UI_UX_SPEC.md) · [Database](DATABASE_ER.md) · [API](API_SPEC.yaml) · [Crypto](CRYPTO_SPEC.md) · [Threats](THREAT_MODEL.md) · [Tests](TEST_PLAN.md) · [Architecture](ARCHITECTURE.md)

## 1. Summary
RailGuard is a prototype that secures printed railway tickets. Each ticket carries an Ed25519-signed QR code that an inspector app can verify with or without internet. When online, the system also detects cancellation and reuse.

The innovation is the combination of cryptographic authentication, offline verification and physical tamper evidence, not the QR code alone.

RailGuard makes forgery difficult and detectable. It does not make paper impossible to copy.

## 2. Problem
**Challenge:** printing of tickets which cannot be counterfeit or forged. Forged and duplicated printed tickets allow unauthorized travel and cause revenue loss.

| Threat | Response |
|---|---|
| Home-made fake ticket | Signature check fails |
| Edited QR data | Signature check fails |
| Edited printed text, genuine QR | App shows signed data; TTE compares it with the print |
| Photocopy or reuse | Duplicate detection plus passenger ID check |
| Use after cancellation | Online status and offline revocation list |

## 3. Goals and non-goals
**Goals:** real verification online and offline; detection of fake, modified, cancelled and reused tickets; readable on laser, inkjet and thermal printers; free tools and free tiers only.

**Non-goals (v1):** IRCTC/PRS/UTS integration, booking or payment, iOS app, holograms, secure ink or special paper.

## 4. Users
| Role | Main job |
|---|---|
| Super Admin | Manage users and the whole system |
| Ticket Operator | Generate, print and cancel tickets |
| TTE / Inspector | Verify tickets, often with poor network |
| Security Admin | Review alerts, devices and keys |

## 5. Scope
| Priority | Features |
|---|---|
| P0 | Signing, ticket generation, PDF, scanner, offline verify, online verify, cancel, sync, duplicate detection, dashboard counts and alerts |
| P1 | Key rotation UI, device management, user management, manual code lookup, load test |
| P2 | Hindi labels, advanced analytics |

Detailed requirements are in [SRS.md](SRS.md).

## 6. Success metrics
Targets to be measured, not claims.

| Metric | Target |
|---|---|
| Tampered QR rejected | 100% of test cases |
| Offline result after QR capture | under 1 s |
| Online verify, warm server, p95 | under 800 ms |
| First-attempt scan on printed samples | at least 95% |
| Lost sync events | 0 |

## 7. Free stack and constraints
React, Node/Express, Flutter (Android), Supabase Free, Vercel Hobby (non-commercial only), Render Free, GitHub. APK is shared directly, with no store fee.

- Render's free service sleeps when idle: warm it up before a demo.
- Supabase Free pauses inactive projects: check it before a demo and keep a seed script and SQL dump.
- Recheck current limits on each provider's pricing page at signup.
- Printer and paper are outside the software cost.

## 8. Milestones
| Week | Deliverable |
|---|---|
| 1 | Repo, database, auth, roles |
| 2 | Keys, signing, verification |
| 3 | Ticket API, QR, PDF, print trial |
| 4 | Web dashboard |
| 5 | Flutter scanner, offline verify |
| 6 | Sync, duplicate engine, alerts |
| 7 | Security tests, load test, deployment |
| 8 | Documentation and demo rehearsal |

## 9. Demo scenarios
1. Generate, print and scan a genuine ticket.
2. Scan a tampered QR; then show an edited print against the signed data.
3. Scan a photocopy at a single-use checkpoint.
4. Verify with internet off.
5. Scan on two offline phones, reconnect and show the conflict.
6. Cancel a ticket and scan it.
7. Compare original and photocopy print features.

## 10. Open questions
- Submission deadline and evaluation criteria?
- Team size and ownership?
- Unreserved tickets too? v1 assumes reserved-style fields.
- Is a thermal printer available?
