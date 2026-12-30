# RailGuard Physical Print Trials Runbook

Reference: `brain/TEST_PLAN.md` §3 (Print tests)

## 1. Objective

Validate that RailGuard Ed25519-signed QR codes generated on A4 (`a4`) and 80 mm thermal (`thermal80`) PDFs scan reliably on real Android TTE devices across printer hardware, physical symbol sizes, and real-world paper degradation.

## 2. Test Matrix

| Variable ID | Dimension | Values |
|---|---|---|
| **P1** | Printer type | Laser, Inkjet, Thermal (80 mm POS) |
| **P2** | QR symbol size | 25 mm, 35 mm, 45 mm |
| **P3** | Physical condition | Original, Photocopy, Crumpled (folded & flattened), Faded (sunlight/abrasion) |

### Test Protocol
- Use **two distinct Android phones** running the RailGuard TTE mobile app (e.g., one mid-range and one budget camera sensor).
- Execute **10 scan attempts per combination** (P1 × P2 × P3) under typical ambient lighting (indoor fluorescent and outdoor platform shade).
- Record **success count (out of 10)**, **median time-to-decode (ms)**, and any decode/signature errors.
- Also verify **T16 (Tampered printed text)**: alter printed passenger name or train number while keeping the original QR code intact; confirm the TTE app displays the original Ed25519-signed payload.

## 3. Acceptance Criteria

- **Minimum pass rate:** ≥ 9/10 successful decodes at **35 mm** and **45 mm** on Laser and Thermal Original prints.
- **25 mm minimum baseline:** Document minimum viable size per printer; if 25 mm falls below 8/10 on Inkjet or Crumpled, enforce **≥ 35 mm** in production PDF templates.
- **Zero false `VALID` results:** Damaged/unreadable QR codes must fail decode cleanly or return `MALFORMED`, never a false `VALID`.

## 4. Recording Matrix

| Combo ID | P1 Printer | P2 Size | P3 Condition | Device A (Success/10, Median ms) | Device B (Success/10, Median ms) | Notes |
|---|---|---|---|---|---|---|
| PT-01 | Laser | 25 mm | Original | | | |
| PT-02 | Laser | 35 mm | Original | | | |
| PT-03 | Laser | 45 mm | Original | | | |
| PT-04 | Laser | 35 mm | Photocopy | | | |
| PT-05 | Laser | 35 mm | Crumpled | | | |
| PT-06 | Laser | 35 mm | Faded | | | |
| PT-07 | Inkjet | 25 mm | Original | | | |
| PT-08 | Inkjet | 35 mm | Original | | | |
| PT-09 | Inkjet | 45 mm | Original | | | |
| PT-10 | Inkjet | 35 mm | Photocopy | | | |
| PT-11 | Inkjet | 35 mm | Crumpled | | | |
| PT-12 | Inkjet | 35 mm | Faded | | | |
| PT-13 | Thermal | 25 mm | Original | | | |
| PT-14 | Thermal | 35 mm | Original | | | |
| PT-15 | Thermal | 45 mm | Original | | | |
| PT-16 | Thermal | 35 mm | Photocopy | | | |
| PT-17 | Thermal | 35 mm | Crumpled | | | |
| PT-18 | Thermal | 35 mm | Faded | | | |

## 5. Sign-Off

- **Tested by:** _______________________
- **Build / Commit SHA:** _______________________
- **Date:** _______________________
- **Recommended production QR size:** ☐ 35 mm  ☐ 45 mm
