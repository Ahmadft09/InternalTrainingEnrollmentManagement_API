import { loadConfig } from './config/env.js';
import { createPgExecutor } from './db/pool.js';
import { initializeSchema } from './db/schema.js';
import { createApp } from './app.js';

async function bootstrap() {
  const config = loadConfig();
  const db = createPgExecutor(config.databaseUrl, config.databaseSsl);

  await initializeSchema(db);
  const app = createApp(db, config);

  const server = app.listen(config.port, () => {
    console.log(`API server running on port ${config.port} (${config.nodeEnv})`);
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
