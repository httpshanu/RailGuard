import { createApp } from './app';
import { getConfig } from './config';
import { InMemoryRepository, PostgresRepository, Repository } from './db/repository';

async function main() {
  const config = getConfig();
  const repo: Repository = config.useInMemoryDb
    ? new InMemoryRepository(config.keyEncryptionKey)
    : new PostgresRepository(config.databaseUrl, config.keyEncryptionKey);

  await repo.init();

  const app = createApp(repo, {
    jwtSecret: config.jwtSecret,
    keyEncryptionKey: config.keyEncryptionKey,
    corsOrigins: config.corsOrigins,
    rateLimitDisable: config.rateLimitDisable,
  });

  const server = app.listen(config.port, () => {
    console.log(
      `RailGuard API listening on http://localhost:${config.port}/api/v1 (${config.useInMemoryDb ? 'in-memory' : 'postgres'})`
    );
  });

  const shutdown = async () => {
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
