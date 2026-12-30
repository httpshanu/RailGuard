# RailGuard: Test Plan

Version 1.0 · 30 December 2026 · Status of all tests: not run

## 1. Levels and tools
| Level | Tool |
|---|---|
| Unit (crypto, rules) | Vitest, flutter_test |
| API integration | Supertest with a separate local Supabase database |
| Web end-to-end | Playwright |
| Mobile and print | Manual on two real phones |
| Load | k6, against local or your own deployment |

Run automated tests in GitHub Actions. Use dummy data and test keys only.

## 2. Test cases
| ID | Steps | Expected |
|---|---|---|
| T1 | Create and scan a genuine ticket in its validity window | VALID |
| T2 | Change date, class or passenger in payload | INVALID_SIGNATURE |
| T3 | QR signed with another key | INVALID_SIGNATURE or UNKNOWN_KEY |
| T4 | Scan again: same device, then second ENTRY device after 10 min | RECHECK, then ALREADY_USED |
| T5 | Cancel, then scan online and on a synced offline phone | CANCELLED |
| T6 | Airplane mode, genuine ticket | OFFLINE_VERIFIED |
| T7 | Offline, second ENTRY scan after 10 min | ALREADY_USED (local) |
| T8 | Two offline phones scan at ENTRY, then sync | Conflict alert |
| T9 | Rotate key, scan old ticket | Accepted |
| T10 | Expired, early, random and oversized QR | EXPIRED, NOT_YET_VALID, MALFORMED, MALFORMED |
| T11 | Revoke key, sync, scan | KEY_REVOKED |
| T12 | Database down; network cut mid-sync | No false VALID; no lost events |
| T13 | Wrong role, expired token, blocked device | 403, 401, 403 |
| T14 | Repeat create request and sync batch | No duplicate records |
| T15 | Two simultaneous ENTRY scans | Exactly one first use |
| T16 | Edit printed text, keep QR | Screen shows original signed data |
| T17 | Manual code lookup | Record shown with "QR not verified" |
| T18 | Compare dashboard counts with database | Equal |

## 3. Print tests
| ID | Variable | Values |
|---|---|---|
| P1 | Printer | Laser, inkjet, thermal |
| P2 | Symbol size | 25, 35, 45 mm |
| P3 | Condition | Original, photocopy, crumpled, faded |

Use two phones, 10 attempts per combination. Record success count and time.

## 4. Load test
Ramp 1 → 50 → 200 virtual users on `/verify/online` with rate limits raised in the test environment only. Record p50, p95, error rate, hardware and data size.

## 5. Exit criteria
All P0 tests pass, no open critical or high defects, crypto test vector passes in Node and Dart, demo rehearsed twice.

## 6. Report template
| Test ID | Date | Build | Result | Evidence | Notes |
|---|---|---|---|---|---|
