import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { connectMongo, disconnectMongo } from './db/mongo.js';

async function bootstrap() {
  const config = loadConfig();
  await connectMongo(config.mongodbUri);
  console.log('Connected to MongoDB');

  const app = createApp(config);

  const server = app.listen(config.port, () => {
    console.log(`API server running on port ${config.port} (${config.nodeEnv})`);
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await disconnectMongo();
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
