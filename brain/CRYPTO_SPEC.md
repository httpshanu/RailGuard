# RailGuard: Cryptography Specification

Version 1.0 · 30 December 2026

## 1. Primitives
| Purpose | Choice |
|---|---|
| Signature | Ed25519 (RFC 8032), Node `crypto`; Dart `cryptography` package |
| Fingerprint | SHA-256 |
| Private key at rest | AES-256-GCM |
| Encoding | UTF-8, base64url without padding |

## 2. QR format
`RG1.<base64url(payload)>.<base64url(signature)>`

The signature covers the exact payload bytes. Ed25519 hashes internally, so do not pre-hash. SHA-256 of the payload is stored only as a fingerprint.

## 3. Payload
| Field | Type | Meaning |
|---|---|---|
| v | integer, must be 1 | Schema version |
| kid | string | Key ID |
| tid | UUID | Ticket ID |
| sn | string | Serial number |
| pr | string | Masked passenger reference |
| tr, src, dst | string | Train number, station codes |
| jd | YYYY-MM-DD | Journey date |
| cls, ch, st | string | Class, coach, seat (st may be empty) |
| fare | integer | Paise |
| iat, nbf, exp | integer | Unix seconds: issued, valid from, expires |

**Canonical form:** keys sorted, no spaces, integers only for numbers, strings in NFC. v1 limits strings to printable ASCII so Node and Dart cannot differ.

## 4. Signing
1. Validate input. 2. Build canonical JSON. 3. Load the ACTIVE key and decrypt it in memory. 4. Sign. 5. In one transaction store ticket, payload, signature, hash and code. 6. Return the QR string.

## 5. Verification
1. Length at most 1,000 characters, exactly three parts, prefix `RG1`, strict base64url.
2. Parse the payload only to read `kid`. Trust nothing yet.
3. Look up the public key. Missing: UNKNOWN_KEY. Revoked: KEY_REVOKED.
4. Verify the 64-byte signature over the decoded payload bytes. Failure: INVALID_SIGNATURE.
5. Validate the schema, and require payload `kid` to match the key used.
6. Continue with record, cancellation, validity and usage checks (SRS section 5).

## 6. Verification code
`base32(SHA-256(signature))`, first 10 characters, RFC 4648 alphabet. It is a lookup aid only. If two tickets ever share a code, the lookup returns both.

## 7. Keys
| State | Signs | Verifies |
|---|---|---|
| ACTIVE (one) | Yes | Yes |
| RETIRED | No | Yes |
| REVOKED | No | No |

- Master key: 32 random bytes in `KEY_ENCRYPTION_KEY`, server only, with an offline backup.
- Encrypt each private key with a new 12-byte IV, using `kid` as additional authenticated data.
- Rotation: generate a pair, retire the old key and activate the new one in one transaction.
- Revocation: every ticket signed by that key stops verifying and must be reissued.
- Devices get public keys over authenticated HTTPS and store them with their status.

## 8. Revocation list
`{"typ":"RGREV","iat":...,"kid":"...","cancelled":["tid"],"revokedKids":["kid"]}`, signed the same way, with prefix `RGREV1`. Devices verify it, reject an `iat` older than the cached one, and show its age. Include only unexpired cancelled tickets. A ticket payload has no `typ`, and a ticket verifier rejects any payload that has one.

## 9. Test vector
**Test key only** (RFC 8032 test 1). Never use it outside tests.

- Seed (hex): `9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60`
- Public key (hex): `d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a`

Payload:
```json
{"ch":"B2","cls":"3A","dst":"NDLS","exp":1800124200,"fare":74500,"iat":1798617600,"jd":"2027-01-15","kid":"rg-test-01","nbf":1799951400,"pr":"T*** U***","sn":"RG27000001","src":"DDN","st":"32","tid":"3f1c9a52-7b0e-4c1d-9a6e-2d8f5b4c1a90","tr":"12018","v":1}
```
Payload SHA-256: `e4e55b5ac7b771c6aa58d766cc34e1356f67786ca332c10a088290025fa729fe`

Signature (base64url):
```text
UxPpxYH9zLe60_jLirNNm0T6lJTWYPQ9G4sdfYQZ__GXY9PbE58CCojnIXjHr94DerM0JEnmAecOPlpv0M6YDw
```
Verification code: `MF2IKYEZLS`

Full QR string (434 characters):
```text
RG1.eyJjaCI6IkIyIiwiY2xzIjoiM0EiLCJkc3QiOiJORExTIiwiZXhwIjoxODAwMTI0MjAwLCJmYXJlIjo3NDUwMCwiaWF0IjoxNzk4NjE3NjAwLCJqZCI6IjIwMjctMDEtMTUiLCJraWQiOiJyZy10ZXN0LTAxIiwibmJmIjoxNzk5OTUxNDAwLCJwciI6IlQqKiogVSoqKiIsInNuIjoiUkcyNzAwMDAwMSIsInNyYyI6IkRETiIsInN0IjoiMzIiLCJ0aWQiOiIzZjFjOWE1Mi03YjBlLTRjMWQtOWE2ZS0yZDhmNWI0YzFhOTAiLCJ0ciI6IjEyMDE4IiwidiI6MX0.UxPpxYH9zLe60_jLirNNm0T6lJTWYPQ9G4sdfYQZ__GXY9PbE58CCojnIXjHr94DerM0JEnmAecOPlpv0M6YDw
```
This string gives QR version 16 at error correction M, or version 19 at Q (computed with the Python `qrcode` library; other encoders may differ). Start print tests at a 35 mm symbol plus quiet zone.

Required tests: Node output equals this signature; Dart verifies it; changing any payload byte fails.
