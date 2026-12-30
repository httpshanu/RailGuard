#!/usr/bin/env node
import crypto from 'node:crypto';

/**
 * Generates cryptographically strong production secrets for RailGuard.
 * Never commit the generated output to version control.
 */
function generateHexSecret(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

const keyEncryptionKey = generateHexSecret(32);
const jwtSecret = generateHexSecret(32);

console.log('# RailGuard Production Secrets (generated locally; do not commit)');
console.log(`KEY_ENCRYPTION_KEY=${keyEncryptionKey}`);
console.log(`JWT_SECRET=${jwtSecret}`);
