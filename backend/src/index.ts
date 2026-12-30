import { createApp } from './app';
import { getConfig } from './config';
import { ensureBootstrapSuperAdmin } from './db/bootstrap';
import { InMemoryRepository, PostgresRepository, Repository } from './db/repository';
import { runRetentionCleanup } from './services/retentionService';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

async function main() {
  const config = getConfig();
  const repo: Repository = config.useInMemoryDb
    ? new InMemoryRepository(config.keyEncryptionKey)
    : new PostgresRepository(config.databaseUrl, config.keyEncryptionKey);

  await repo.init();

  if (config.superAdminEmail && config.superAdminPassword) {
    await ensureBootstrapSuperAdmin(repo, {
      email: config.superAdminEmail,
      password: config.superAdminPassword,
      name: config.superAdminName,
    });
  }

  const app = createApp(repo, {
    nodeEnv: config.nodeEnv,
    jwtSecret: config.jwtSecret,
    keyEncryptionKey: config.keyEncryptionKey,
    corsOrigins: config.corsOrigins,
    rateLimitDisable: config.rateLimitDisable,
    googleClientId: config.googleClientId,
    firebaseProjectId: config.firebaseProjectId,
    firebaseServiceAccountJson: config.firebaseServiceAccountJson,
  });

  let retentionTimer: NodeJS.Timeout | null = null;
  if (config.enableRetentionCron) {
    retentionTimer = setInterval(() => {
      runRetentionCleanup(repo, { scanDays: 90, auditDays: 365 })
        .then((result) => {
          console.log(
            JSON.stringify({
              level: 'info',
              timestamp: new Date().toISOString(),
              job: 'retention-cleanup',
              ...result,
            })
          );
        })
        .catch((err) => {
          console.error(
            JSON.stringify({
              level: 'error',
              timestamp: new Date().toISOString(),
              job: 'retention-cleanup',
              message: (err as Error).message,
            })
          );
        });
    }, ONE_DAY_MS);
    retentionTimer.unref();
  }

  const server = app.listen(config.port, () => {
    console.log(
      `RailGuard API listening on http://localhost:${config.port}/api/v1 (${config.useInMemoryDb ? 'in-memory' : 'postgres'})`
    );
  });

  const shutdown = async () => {
    if (retentionTimer) {
      clearInterval(retentionTimer);
    }
    server.close();
    await repo.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start RailGuard backend:', err);
  process.exit(1);
});
