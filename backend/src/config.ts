import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const DEFAULT_DEV_KEY_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const DEFAULT_DEV_JWT_SECRET = 'dev-only-change-in-production-min-32-chars';

export function getConfig() {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const port = Number(process.env.PORT ?? 4000);
  const databaseUrl = process.env.DATABASE_URL ?? '';
  const useInMemoryDb =
    process.env.USE_IN_MEMORY_DB === 'true' || !databaseUrl;
  const keyEncryptionKeyHex =
    process.env.KEY_ENCRYPTION_KEY ??
    (nodeEnv === 'production' ? '' : DEFAULT_DEV_KEY_ENCRYPTION_KEY);
  const jwtSecret =
    process.env.JWT_SECRET ??
    (nodeEnv === 'production' ? '' : DEFAULT_DEV_JWT_SECRET);
  const corsOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (keyEncryptionKeyHex.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(keyEncryptionKeyHex)) {
    throw new Error('KEY_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)');
  }
  if (!jwtSecret || jwtSecret.length < 16) {
    throw new Error('JWT_SECRET must be configured');
  }

  return {
    nodeEnv,
    port,
    databaseUrl,
    useInMemoryDb,
    keyEncryptionKey: Buffer.from(keyEncryptionKeyHex, 'hex'),
    jwtSecret,
    corsOrigins,
    rateLimitDisable: process.env.DISABLE_RATE_LIMIT === 'true',
    kmsProvider: process.env.KMS_PROVIDER ?? 'local',
    enableRetentionCron: process.env.ENABLE_RETENTION_CRON === 'true',
    googleClientId: (process.env.GOOGLE_CLIENT_ID ?? '').trim(),
    firebaseProjectId: (process.env.FIREBASE_PROJECT_ID ?? '').trim(),
    firebaseServiceAccountJson: (process.env.FIREBASE_SERVICE_ACCOUNT_JSON ?? '').trim(),
    superAdminEmail: (process.env.SUPER_ADMIN_EMAIL ?? '').trim().toLowerCase(),
    superAdminPassword: process.env.SUPER_ADMIN_PASSWORD ?? '',
    superAdminName: (process.env.SUPER_ADMIN_NAME ?? 'Super Admin').trim(),
  };
}
