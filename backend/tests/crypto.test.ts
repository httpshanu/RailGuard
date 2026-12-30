import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  encodeBase64Url,
  generateEd25519KeyPair,
  parseTicketQrStructure,
  privateKeyFromSeed,
  signRevocationList,
  signTicketPayload,
  TicketPayload,
  verifyEd25519,
} from '../src/crypto/ed25519';
import { decryptPrivateKey, encryptPrivateKey } from '../src/crypto/keyVault';

describe('RailGuard Ed25519 & Canonical JSON (CRYPTO_SPEC)', () => {
  const TEST_SEED_HEX = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
  const TEST_PUB_HEX = 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
  const EXPECTED_PAYLOAD_HASH = 'e4e55b5ac7b771c6aa58d766cc34e1356f67786ca332c10a088290025fa729fe';
  const EXPECTED_SIG_B64 =
    'UxPpxYH9zLe60_jLirNNm0T6lJTWYPQ9G4sdfYQZ__GXY9PbE58CCojnIXjHr94DerM0JEnmAecOPlpv0M6YDw';
  const EXPECTED_CODE = 'MF2IKYEZLS';
  const EXPECTED_QR =
    'RG1.eyJjaCI6IkIyIiwiY2xzIjoiM0EiLCJkc3QiOiJORExTIiwiZXhwIjoxODAwMTI0MjAwLCJmYXJlIjo3NDUwMCwiaWF0IjoxNzk4NjE3NjAwLCJqZCI6IjIwMjctMDEtMTUiLCJraWQiOiJyZy10ZXN0LTAxIiwibmJmIjoxNzk5OTUxNDAwLCJwciI6IlQqKiogVSoqKiIsInNuIjoiUkcyNzAwMDAwMSIsInNyYyI6IkRETiIsInN0IjoiMzIiLCJ0aWQiOiIzZjFjOWE1Mi03YjBlLTRjMWQtOWE2ZS0yZDhmNWI0YzFhOTAiLCJ0ciI6IjEyMDE4IiwidiI6MX0.UxPpxYH9zLe60_jLirNNm0T6lJTWYPQ9G4sdfYQZ__GXY9PbE58CCojnIXjHr94DerM0JEnmAecOPlpv0M6YDw';

  const TEST_PAYLOAD: TicketPayload = {
    v: 1,
    kid: 'rg-test-01',
    tid: '3f1c9a52-7b0e-4c1d-9a6e-2d8f5b4c1a90',
    sn: 'RG27000001',
    pr: 'T*** U***',
    tr: '12018',
    src: 'DDN',
    dst: 'NDLS',
    jd: '2027-01-15',
    cls: '3A',
    ch: 'B2',
    st: '32',
    fare: 74500,
    iat: 1798617600,
    nbf: 1799951400,
    exp: 1800124200,
  };

  it('matches the exact RFC 8032 test vector in CRYPTO_SPEC section 9', () => {
    const seed = Buffer.from(TEST_SEED_HEX, 'hex');
    const privKey = privateKeyFromSeed(seed);
    const spki = crypto.createPublicKey(privKey).export({ format: 'der', type: 'spki' }) as Buffer;
    const derivedPubHex = spki.subarray(spki.length - 32).toString('hex');
    expect(derivedPubHex).toBe(TEST_PUB_HEX);

    const signed = signTicketPayload(TEST_PAYLOAD, seed);
    expect(signed.payloadHash).toBe(EXPECTED_PAYLOAD_HASH);
    expect(signed.signatureB64).toBe(EXPECTED_SIG_B64);
    expect(signed.verificationCode).toBe(EXPECTED_CODE);
    expect(signed.qr).toBe(EXPECTED_QR);
    expect(signed.qr.length).toBe(434);

    const parsed = parseTicketQrStructure(signed.qr);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(verifyEd25519(parsed.payloadBytes, parsed.sigBytes, TEST_PUB_HEX)).toBe(true);
    }
  });

  it('fails signature verification if any payload byte is changed', () => {
    const seed = Buffer.from(TEST_SEED_HEX, 'hex');
    const signed = signTicketPayload(TEST_PAYLOAD, seed);
    const [, payloadB64, sigB64] = signed.qr.split('.');
    const decoded = Buffer.from(payloadB64, 'base64url').toString('utf8');
    const tampered = decoded.replace('"3A"', '"2A"');
    const tamperedQr = `RG1.${encodeBase64Url(Buffer.from(tampered, 'utf8'))}.${sigB64}`;

    const parsed = parseTicketQrStructure(tamperedQr);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(verifyEd25519(parsed.payloadBytes, parsed.sigBytes, TEST_PUB_HEX)).toBe(false);
    }
  });

  it('rejects ticket payloads that contain typ (e.g. RGREV)', () => {
    const seed = Buffer.from(TEST_SEED_HEX, 'hex');
    const rev = signRevocationList(
      {
        typ: 'RGREV',
        iat: 1798617600,
        kid: 'rg-test-01',
        cancelled: [],
        revokedKids: [],
      },
      seed
    );
    expect(rev.token.startsWith('RGREV1.')).toBe(true);

    // Even if wrapped with RG1 prefix, ticket parser must reject payload with typ
    const fakeTicketQr = `RG1.${rev.payloadB64}.${rev.signatureB64}`;
    const parsed = parseTicketQrStructure(fakeTicketQr);
    expect(parsed.ok).toBe(false);
  });

  it('rejects non-integer numbers and non-ASCII strings in canonical JSON', () => {
    expect(() => canonicalJson({ fare: 12.5 })).toThrow();
    expect(() => canonicalJson({ name: 'Tést' })).toThrow();
  });

  it('encrypts and decrypts private keys with AES-256-GCM using kid as AAD', () => {
    const masterKey = crypto.randomBytes(32);
    const { seed } = generateEd25519KeyPair();
    const encrypted = encryptPrivateKey(seed, 'rg-2026-01', masterKey);
    expect(encrypted.iv.length).toBe(12);

    const decrypted = decryptPrivateKey(encrypted, 'rg-2026-01', masterKey);
    expect(decrypted.equals(seed)).toBe(true);

    // Wrong AAD (kid) must fail authentication
    expect(() => decryptPrivateKey(encrypted, 'rg-2026-02', masterKey)).toThrow();
  });
});
