import crypto from 'node:crypto';

export interface EncryptedKeyMaterial {
  encryptedPrivateKey: Buffer;
  iv: Buffer;
  authTag: Buffer;
}

export function encryptPrivateKey(
  privateKeyBytes: Buffer,
  kid: string,
  masterKey: Buffer
): EncryptedKeyMaterial {
  if (masterKey.length !== 32) {
    throw new Error('Master key must be 32 bytes');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey, iv);
  cipher.setAAD(Buffer.from(kid, 'utf8'));
  const encryptedPrivateKey = Buffer.concat([
    cipher.update(privateKeyBytes),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return { encryptedPrivateKey, iv, authTag };
}

export function decryptPrivateKey(
  material: EncryptedKeyMaterial,
  kid: string,
  masterKey: Buffer
): Buffer {
  if (masterKey.length !== 32) {
    throw new Error('Master key must be 32 bytes');
  }
  if (material.iv.length !== 12) {
    throw new Error('IV must be 12 bytes');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey, material.iv);
  decipher.setAAD(Buffer.from(kid, 'utf8'));
  decipher.setAuthTag(material.authTag);
  return Buffer.concat([
    decipher.update(material.encryptedPrivateKey),
    decipher.final(),
  ]);
}
