# RailGuard: Threat Model

Version 1.0 · 30 December 2026 · Method: STRIDE

## 1. Assets
Signing private key, master encryption key, ticket records, scan history, user sessions, passenger references.

## 2. Trust boundaries
```mermaid
flowchart LR
  P[Printed ticket: untrusted] --> M[TTE phone: semi-trusted]
  B[Browser: untrusted input] --> A[API: trusted]
  M --> A
  A --> D[(Database)]
  S[Server secrets] --> A
```

## 3. Threats
| ID | STRIDE | Threat | Mitigation | Residual risk |
|---|---|---|---|---|
| TH-01 | Spoofing | Fake QR with attacker's key | Only cached or server keys accepted | Low |
| TH-02 | Tampering | Payload edited | Signature check | Low |
| TH-03 | Tampering | Printed text edited, QR intact | Compare signed data on screen | TTE may skip it |
| TH-04 | Spoofing | Photocopied ticket | Usage rules, ID check | Offline across devices is missed until sync |
| TH-05 | Info disclosure | Signing key leak | Encrypted at rest, revoke and rotate | Offline devices stay exposed until sync |
| TH-06 | Elevation | Operator issues fraudulent ticket | Roles, audit log, review | Insider misuse remains possible |
| TH-07 | Spoofing | Stolen TTE phone or session | PIN, 72 h offline limit, device block | Window until expiry |
| TH-08 | Tampering | Local SQLite edited on rooted phone | App-private storage, server recheck on sync | Offline results on that phone untrustworthy |
| TH-09 | Repudiation | User denies a scan or cancel | User and device on every log | Shared logins weaken this |
| TH-10 | Tampering | Device clock changed | Compare with server time, flag drift | Offline expiry can be fooled |
| TH-11 | Denial of service | API flooding | Rate limits, offline mode | Free tier is small |
| TH-12 | Tampering | Old revocation list replayed or stale | Signed, monotonic `iat`, show age | New cancellations missed |
| TH-13 | Tampering | SQL injection, XSS | Zod, parameterised queries, output escaping, CSP | Needs testing |
| TH-14 | Info disclosure | Personal data read from QR | Masked reference only; QR is signed, not encrypted | Journey details are readable |
| TH-15 | Spoofing | Password guessing | Login rate limit, strong passwords | No MFA in v1 |

## 4. Known limitations
- Paper can be photocopied; print features are deterrents only.
- Disconnected devices cannot share usage.
- Thermal prints fade with heat and light.
- Free hosting is not a production platform.
- No independent security audit has been done.

## 5. Before real deployment
HSM-held keys, MFA, security stationery, penetration test, data protection review, railway approval and API access.
