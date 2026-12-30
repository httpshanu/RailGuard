import bcrypt from 'bcryptjs';
import { Repository } from './repository';

export interface BootstrapSuperAdminOptions {
  email: string;
  password: string;
  name?: string;
}

/**
 * Ensures the configured bootstrap Super Admin exists and is active.
 */
export async function ensureBootstrapSuperAdmin(
  repo: Repository,
  options: BootstrapSuperAdminOptions
): Promise<void> {
  const email = options.email.trim().toLowerCase();
  if (!email || !options.password) {
    return;
  }

  const existing = await repo.findUserByEmail(email);
  if (!existing) {
    const passwordHash = await bcrypt.hash(options.password, 10);
    await repo.createUser({
      email,
      name: options.name?.trim() || 'Super Admin',
      role: 'SUPER_ADMIN',
      passwordHash,
      active: true,
    });
    return;
  }

  if (existing.role !== 'SUPER_ADMIN' || !existing.active) {
    await repo.updateUser(existing.id, {
      role: 'SUPER_ADMIN',
      active: true,
    });
  }
}
