import crypto from 'node:crypto';
import { z } from 'zod';

const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const TicketPayloadSchema = z
  .object({
    v: z.literal(1),
    kid: z.string().min(1),
    tid: z.string().uuid(),
    sn: z.string().min(1),
    pr: z.string().min(1),
    tr: z.string().min(1),
    src: z.string().min(1),
    dst: z.string().min(1),
    jd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    cls: z.string().min(1),
    ch: z.string().min(1),
    st: z.string(),
    fare: z.number().int().min(0),
    iat: z.number().int(),
    nbf: z.number().int(),
    exp: z.number().int(),
  })
  .strict()
  .refine((d) => d.exp > d.nbf, { message: 'exp must be greater than nbf' })
  .refine((d) => d.src !== d.dst, { message: 'src and dst must differ' });

export type TicketPayload = z.infer<typeof TicketPayloadSchema>;

export interface RevocationPayload {
  typ: 'RGREV';
  iat: number;
  kid: string;
  cancelled: string[];
  revokedKids: string[];
}

function assertPrintableAscii(str: string): string {
  const normalized = str.normalize('NFC');
  if (!/^[\x20-\x7E]*$/.test(normalized)) {
    throw new Error('Canonical JSON v1 only allows printable ASCII strings');
  }
  return normalized;
}

function serializeCanonicalValue(val: unknown): string {
  if (typeof val === 'string') {
    return JSON.stringify(assertPrintableAscii(val));
  }
  if (typeof val === 'number') {
    if (!Number.isInteger(val)) {
      throw new Error('Canonical JSON only allows integer numbers');
    }
    return String(val);
  }
  if (typeof val === 'boolean') {
    return val ? 'true' : 'false';
  }
  if (Array.isArray(val)) {
    return `[${val.map((item) => serializeCanonicalValue(item)).join(',')}]`;
  }
  if (val !== null && typeof val === 'object') {
    const record = val as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const entries: string[] = [];
    for (const k of keys) {
      const v = record[k];
      if (v === undefined) continue;
      entries.push(`${JSON.stringify(assertPrintableAscii(k))}:${serializeCanonicalValue(v)}`);
    }
    return `{${entries.join(',')}}`;
  }
  throw new Error(`Unsupported canonical JSON value type: ${typeof val}`);
}

export function canonicalJson(obj: Record<string, unknown>): string {
  return serializeCanonicalValue(obj);
}

export function encodeBase64Url(buf: Buffer): string {
  return buf.toString('base64url');
}

export function decodeBase64UrlStrict(input: string): Buffer | null {
  if (!input || input.length % 4 === 1 || !/^[A-Za-z0-9_-]+$/.test(input)) {
    return null;
  }
  try {
    const decoded = Buffer.from(input, 'base64url');
    if (decoded.toString('base64url') !== input) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function computeVerificationCode(signatureBytes: Buffer): string {
  const digest = crypto.createHash('sha256').update(signatureBytes).digest();
  return encodeBase32(digest).slice(0, 10);
}

export function sha256Hex(bytes: Buffer): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

export function privateKeyFromSeed(seed: Buffer): crypto.KeyObject {
  if (seed.length !== 32) {
    throw new Error('Ed25519 seed must be 32 bytes');
  }
  const der = Buffer.concat([PKCS8_ED25519_PREFIX, seed]);
  return crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
}

export function publicKeyFromHex(hex: string): crypto.KeyObject {
  const raw = Buffer.from(hex, 'hex');
  if (raw.length !== 32) {
    throw new Error('Ed25519 public key must be 32 bytes');
  }
  const der = Buffer.concat([SPKI_ED25519_PREFIX, raw]);
  return crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
}

export function generateEd25519KeyPair(): { seed: Buffer; publicKeyHex: string } {
  const seed = crypto.randomBytes(32);
  const privKey = privateKeyFromSeed(seed);
  const pubKey = crypto.createPublicKey(privKey);
  const spki = pubKey.export({ format: 'der', type: 'spki' }) as Buffer;
  const rawPub = spki.subarray(spki.length - 32);
  return {
    seed,
    publicKeyHex: rawPub.toString('hex'),
  };
}

export function signEd25519(messageBytes: Buffer, seed: Buffer): Buffer {
  const privKey = privateKeyFromSeed(seed);
  return crypto.sign(null, messageBytes, privKey);
}

export function verifyEd25519(
  messageBytes: Buffer,
  signatureBytes: Buffer,
  publicKeyHex: string
): boolean {
  if (signatureBytes.length !== 64) {
    return false;
  }
  try {
    const pubKey = publicKeyFromHex(publicKeyHex);
    return crypto.verify(null, messageBytes, pubKey, signatureBytes);
  } catch {
    return false;
  }
}

export function signTicketPayload(payload: TicketPayload, seed: Buffer) {
  const validated = TicketPayloadSchema.parse(payload);
  const payloadJson = canonicalJson(validated as unknown as Record<string, unknown>);
  const payloadBytes = Buffer.from(payloadJson, 'utf8');
  const signatureBytes = signEd25519(payloadBytes, seed);
  const payloadB64 = encodeBase64Url(payloadBytes);
  const signatureB64 = encodeBase64Url(signatureBytes);
  const verificationCode = computeVerificationCode(signatureBytes);
  const payloadHash = sha256Hex(payloadBytes);
  const qr = `RG1.${payloadB64}.${signatureB64}`;

  return {
    payloadJson,
    payloadBytes,
    payloadB64,
    payloadHash,
    signatureBytes,
    signatureB64,
    verificationCode,
    qr,
  };
}

export function signRevocationList(payload: RevocationPayload, seed: Buffer) {
  const payloadJson = canonicalJson(payload as unknown as Record<string, unknown>);
  const payloadBytes = Buffer.from(payloadJson, 'utf8');
  const signatureBytes = signEd25519(payloadBytes, seed);
  const payloadB64 = encodeBase64Url(payloadBytes);
  const signatureB64 = encodeBase64Url(signatureBytes);
  return {
    payloadJson,
    payloadB64,
    signatureB64,
    token: `RGREV1.${payloadB64}.${signatureB64}`,
  };
}

export type ParsedQrResult =
  | {
      ok: true;
      payloadBytes: Buffer;
      rawObj: Record<string, unknown>;
      kid: string;
      sigBytes: Buffer;
    }
  | {
      ok: false;
      reason: string;
    };

export function parseTicketQrStructure(qr: string): ParsedQrResult {
  if (typeof qr !== 'string' || qr.length === 0 || qr.length > 1000) {
    return { ok: false, reason: 'QR length invalid' };
  }
  const parts = qr.split('.');
  if (parts.length !== 3) {
    return { ok: false, reason: 'QR must have 3 dot-separated parts' };
  }
  const [prefix, payloadB64, sigB64] = parts;
  if (prefix !== 'RG1') {
    return { ok: false, reason: 'Invalid QR prefix' };
  }
  const payloadBytes = decodeBase64UrlStrict(payloadB64);
  if (!payloadBytes) {
    return { ok: false, reason: 'Invalid base64url payload' };
  }
  const sigBytes = decodeBase64UrlStrict(sigB64);
  if (!sigBytes || sigBytes.length !== 64) {
    return { ok: false, reason: 'Invalid signature encoding or length' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(payloadBytes.toString('utf8'));
  } catch {
    return { ok: false, reason: 'Payload is not valid JSON' };
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'Payload must be a JSON object' };
  }

  const rawObj = parsed as Record<string, unknown>;
  if ('typ' in rawObj) {
    return { ok: false, reason: 'Ticket payload must not contain typ' };
  }
  if (typeof rawObj.kid !== 'string' || rawObj.kid.length === 0) {
    return { ok: false, reason: 'Payload missing kid' };
  }

  return {
    ok: true,
    payloadBytes,
    rawObj,
    kid: rawObj.kid,
    sigBytes,
  };
}
