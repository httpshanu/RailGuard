import bcrypt from 'bcryptjs';
import { getConfig } from '../config';
import { ensureBootstrapSuperAdmin } from './bootstrap';
import { PostgresRepository } from './repository';

const SEED_USERS = [
  {
    email: 'admin@railguard.dev',
    name: 'Super Admin',
    role: 'SUPER_ADMIN' as const,
    password: 'AdminPassword123!',
  },
  {
    email: 'operator@railguard.dev',
    name: 'Counter Operator',
    role: 'OPERATOR' as const,
    password: 'OperatorPassword123!',
  },
  {
    email: 'tte@railguard.dev',
    name: 'Onboard TTE',
    role: 'TTE' as const,
    password: 'TtePassword123!',
  },
  {
    email: 'security@railguard.dev',
    name: 'Security Admin',
    role: 'SECURITY_ADMIN' as const,
    password: 'SecurityPassword123!',
  },
];

async function runSeed() {
  const config = getConfig();
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL must be set to seed PostgreSQL');
  }
  const repo = new PostgresRepository(config.databaseUrl, config.keyEncryptionKey);
  await repo.init();

  for (const u of SEED_USERS) {
    const existing = await repo.findUserByEmail(u.email);
    if (!existing) {
      const passwordHash = await bcrypt.hash(u.password, 10);
      await repo.createUser({
        email: u.email,
        name: u.name,
        role: u.role,
        passwordHash,
      });
      console.log(`Seeded user: ${u.email} (${u.role})`);
    } else {
      console.log(`User already exists: ${u.email}`);
    }
  }

  if (config.superAdminEmail && config.superAdminPassword) {
    await ensureBootstrapSuperAdmin(repo, {
      email: config.superAdminEmail,
      password: config.superAdminPassword,
      name: config.superAdminName,
    });
    console.log(`Ensured bootstrap Super Admin: ${config.superAdminEmail}`);
  }

  await repo.close();
  console.log('Seed completed.');
}

runSeed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
