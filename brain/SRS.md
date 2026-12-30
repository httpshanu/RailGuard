# RailGuard: Software Requirements Specification

Version 1.0 · 30 December 2026

## 1. Scope
Three applications on one backend: web (admin and operator), REST API, and an Android TTE app. See [ARCHITECTURE.md](ARCHITECTURE.md).

## 2. Definitions
| Term | Meaning |
|---|---|
| TTE | Travelling Ticket Examiner |
| kid | Signing key ID |
| Payload | Signed ticket data inside the QR |
| Checkpoint | ENTRY (single use) or ONBOARD (rechecks allowed) |
| Revocation list | Signed list of cancelled tickets and revoked keys |

## 3. Assumptions
- Devices are Android phones with a camera. Set the minimum Android version to what the chosen Flutter packages require.
- A device must log in and sync keys online at least once before offline use.
- Only dummy passenger data is used.

## 4. Functional requirements
| ID | Requirement | Acceptance criteria | Pri | Tests |
|---|---|---|---|---|
| FR-01 | Create ticket with passenger reference, train, stations, date, class, coach, seat, fare, booking ref | Invalid input returns 400 with field errors | P0 | T1 |
| FR-02 | Unique ticket ID and serial | Enforced by database | P0 | T14 |
| FR-03 | Server-side Ed25519 signing | Private key never leaves server | P0 | T1, T3 |
| FR-04 | QR with full signed payload | Verifiable without network | P0 | T6 |
| FR-05 | PDF preview and download (A4, 80 mm) | Printed QR scans | P0 | P1–P3 |
| FR-06 | Search, view, cancel, history | Cancel needs a reason and is audited | P0 | T5 |
| FR-07 | Idempotent creation | Same Idempotency-Key and body returns same ticket | P1 | T14 |
| FR-08 | QR structure and version check | Bad input gives MALFORMED, no crash | P0 | T10 |
| FR-09 | Signature verification by kid | Any changed byte fails | P0 | T2 |
| FR-10 | Validity window | EXPIRED and NOT_YET_VALID distinct | P0 | T10 |
| FR-11 | Online verification | Record, cancellation, usage checked; scan logged | P0 | T4, T5 |
| FR-12 | Offline verification | Works in airplane mode | P0 | T6, T7 |
| FR-13 | Event sync | Retried; duplicates ignored | P0 | T8, T14 |
| FR-14 | Manual code lookup | Online only; marked "QR not verified" | P1 | T17 |
| FR-15 | Dashboard counts and daily chart | Real data only | P0 | T18 |
| FR-16 | Alerts: list, acknowledge, resolve | Created by rules in section 6 | P0 | T8 |
| FR-17 | Device approve and block | Blocked device is refused | P1 | T13 |
| FR-18 | Key list, rotate, revoke | Old tickets verify after rotation | P1 | T9, T11 |
| FR-19 | User and role management | Super Admin only | P1 | T13 |

## 5. Verification results
Evaluated in this order: structure, key, signature, record match, cancellation, validity, usage.

| Result | Meaning | Colour | Offline |
|---|---|---|---|
| VALID | All online checks passed | Green | No |
| OFFLINE_VERIFIED | Signature and local checks passed | Green with amber band | Only |
| RECHECK | Permitted repeat inspection | Amber | Yes |
| ALREADY_USED | Reuse against policy | Red | Local only |
| SUSPICIOUS | Unusual or conflicting scans | Amber | No |
| CANCELLED | Ticket cancelled | Red | From list |
| EXPIRED / NOT_YET_VALID | Outside validity window | Red | Yes |
| MALFORMED | Not a RailGuard QR | Red | Yes |
| INVALID_SIGNATURE | Signature failed | Red | Yes |
| TICKET_NOT_FOUND | Signed but no record; critical alert | Red | No |
| MODIFIED_TICKET | Signed but differs from record; possible key misuse | Red | No |
| UNKNOWN_KEY | Key not cached or unknown | Amber | Yes |
| KEY_REVOKED | Key revoked | Red | From list |

Sync state (PENDING, SYNCED, FAILED) is separate from the result.

## 6. Duplicate and alert rules
Apply in order; the first match wins. Values are configurable.

| Condition | Result |
|---|---|
| Ticket cancelled | CANCELLED, alert |
| Same device, within 10 minutes of its previous scan, same checkpoint | RECHECK |
| Prior use at a different location with implausible travel time, or on a different train | SUSPICIOUS, alert |
| ENTRY checkpoint and ticket already used at ENTRY | ALREADY_USED, alert |
| ONBOARD checkpoint and already scanned onboard on the same train | RECHECK |
| Otherwise | VALID |

Five or more invalid scans from one device in one minute creates a SUSPICIOUS_DEVICE alert.

## 7. Non-functional requirements
| ID | Requirement |
|---|---|
| NFR-01 | Offline result under 1 s; online p95 under 800 ms (warm) |
| NFR-02 | HTTPS only; JWT auth; role checks on every protected route |
| NFR-03 | Rate limits: login 5/min per IP, verify 120/min per device |
| NFR-04 | QR and logs carry minimum personal data |
| NFR-05 | Stateless API, paginated lists, indexed lookups |
| NFR-06 | Server or database failure never returns VALID |
| NFR-07 | Results use icon and text as well as colour |
| NFR-08 | Retention proposal: scan logs 90 days, audit logs 1 year |
| NFR-09 | No paid service or paid API |

## 8. Interfaces
- **API:** [API_SPEC.yaml](API_SPEC.yaml)
- **Database:** [DATABASE_ER.md](DATABASE_ER.md)
- **Hardware:** phone camera and torch; laser, inkjet and 203 dpi thermal printers

## 9. Roles
| Action | Super Admin | Operator | TTE | Security |
|---|---|---|---|---|
| Users | Yes | No | No | No |
| Create, cancel, PDF | Yes | Yes | No | No |
| Verify | Yes | No | Yes | Yes |
| Alerts, history | Yes | No | No | Yes |
| Keys, devices | Yes | No | No | Yes |

## 10. Acceptance
All P0 requirements work from the UI, their tests pass, and no success result is hardcoded.
