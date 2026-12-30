# RailGuard: UI/UX Specification

Version 1.0 · 30 December 2026

## 1. Direction
An operations tool for railway staff. The one bold element is the verification result, designed like a railway signal. Everything else stays quiet and dense.

## 2. Tokens
| Token | Hex | Use |
|---|---|---|
| navy | #0B2545 | Navigation, headings, primary buttons |
| paper | #F5F7FA | Page background |
| surface | #FFFFFF | Panels, tables |
| ink | #14202E | Body text |
| signal-red | #B3261E | Reject, destructive actions, brand accent |
| signal-green | #1B6E43 | Accept |
| signal-amber | #F2A900 | Caution (use ink text on it) |

- **Type:** IBM Plex Sans; IBM Plex Mono only for ticket IDs and codes. Both are free. Bundle them in the app.
- **Scale:** 12, 14, 16, 20, 28, 40 px. Spacing in multiples of 4. Radius 6 px.
- **Icons:** Lucide on web, Material icons on Android.

## 3. Web information architecture
`Login → Dashboard | Tickets | Alerts | Devices | Keys | Users`

Show only the items the role can use.

| Screen | Content | Main actions | Empty state |
|---|---|---|---|
| Login | Email, password | Sign in | n/a |
| Dashboard | Generated, verified, invalid, duplicate, cancelled, pending sync; daily chart; recent alerts | Date filter | "No scans in this period" |
| Tickets | Search, filters, paginated table | Generate ticket | "No tickets yet. Generate one." |
| Generate | Journey form, review step | Generate ticket | n/a |
| Ticket detail | Fields, print preview, scan history | Download PDF, Cancel ticket | "Not scanned yet" |
| Alerts | Severity, type, ticket, device, time | Acknowledge, Resolve | "No open alerts" |
| Devices | Label, user, last sync, pending count | Approve, Block | "No devices registered" |
| Keys | kid, status, dates | Rotate key, Revoke key | n/a |
| Users | Name, role, status | Add user, Disable | n/a |

Rotate, revoke and cancel need a confirmation dialog that names the consequence.

## 4. Mobile (TTE)
Bottom navigation: Home, Scan, History, Sync. Device info and Settings open from Home.

```text
Scanner                       Result
+----------------------+      +----------------------+
| Offline   ENTRY  [T] |      | ████ DO NOT ACCEPT   |
|                      |      | Already used         |
|      +--------+      |      +----------------------+
|      |   QR   |      |      | 12018  DDN → NDLS    |
|      +--------+      |      | 15 Jan 2027  3A      |
|                      |      | B2 / 32   T*** U***  |
| Point at ticket QR   |      | Signature: verified  |
| [Enter code]         |      | Previous: 09:14 G2   |
+----------------------+      | [Scan next ticket]   |
                              +----------------------+
```

Other screens: Login, Home (connectivity, key sync age, pending count), Offline verification (the result screen with offline lines), History, Pending sync, Device information, Profile and settings.

## 5. Result states
| Results | Headline | Colour | Feedback |
|---|---|---|---|
| VALID | Accept ticket | Green | One short vibration |
| OFFLINE_VERIFIED | Signature verified offline | Green, amber band | One vibration |
| RECHECK, SUSPICIOUS, UNKNOWN_KEY | Check before accepting | Amber | Two vibrations |
| All others | Do not accept | Red | Long vibration |

- Always show the signed data so the TTE can compare it with the print.
- On RECHECK add: "Match the passenger's ID."
- Offline results always state "Global duplicate check unavailable" and the age of the revocation list.
- Never show signed-data fields as trusted when the signature fails.

## 6. Messages
| Case | Text |
|---|---|
| Camera denied | Camera access is off. Allow it in Settings, or enter the code. |
| Not a RailGuard QR | This is not a RailGuard ticket QR. |
| No keys cached | Connect once to download verification keys. |
| Sync failed | 3 scans are saved on this phone. Retry when online. |
| Session expired | Sign in again. Saved scans are kept. |

## 7. Printed ticket
Order: header with "PROTOTYPE - NOT VALID FOR TRAVEL", route and train, date/class/coach/seat, QR with a clear quiet zone, serial and verification code, instructions. Guilloche sits behind text, never behind the QR. No official Railway logo.

## 8. Accessibility and responsiveness
Contrast at least 4.5:1, touch targets at least 48 dp, visible keyboard focus, labelled form fields, tables scroll on small screens, reduced motion respected.
