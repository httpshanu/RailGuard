import { getConfig } from '../config';
import { InMemoryRepository, PostgresRepository, Repository } from '../db/repository';
import { runRetentionCleanup } from '../services/retentionService';

async function main() {
  const config = getConfig();
  const scanDays = Number(process.env.RETENTION_SCAN_DAYS ?? 90);
  const auditDays = Number(process.env.RETENTION_AUDIT_DAYS ?? 365);

  const repo: Repository = config.useInMemoryDb
    ? new InMemoryRepository(config.keyEncryptionKey)
    : new PostgresRepository(config.databaseUrl, config.keyEncryptionKey);

  await repo.init();
  try {
    const result = await runRetentionCleanup(repo, { scanDays, auditDays });
    console.log(
      JSON.stringify({
        level: 'info',
        timestamp: new Date().toISOString(),
        job: 'retention-cleanup',
        ...result,
      })
    );
  } finally {
    await repo.close();
  }
}

main().catch((err) => {
  console.error(
    JSON.stringify({
      level: 'error',
      timestamp: new Date().toISOString(),
      job: 'retention-cleanup',
      message: (err as Error).message,
    })
  );
  process.exit(1);
});
