import dotenv from 'dotenv';

dotenv.config();

export interface AppConfig {
  port: number;
  nodeEnv: string;
  databaseUrl: string;
  databaseSsl: boolean;
  jwtSecret: string;
  jwtExpiresIn: string;
  corsAllowedOrigins: string[];
}

export function loadConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const port = Number(process.env.PORT || 5000);
  const databaseUrl = process.env.DATABASE_URL || '';
  const databaseSsl =
    process.env.DATABASE_SSL === 'true' ||
    databaseUrl.includes('sslmode=require') ||
    (nodeEnv === 'production' && !databaseUrl.includes('localhost'));

  const jwtSecret = process.env.JWT_SECRET || '';
  if (nodeEnv !== 'test') {
    if (!databaseUrl) {
      throw new Error('DATABASE_URL environment variable is required');
    }
    if (!jwtSecret || jwtSecret.length < 16) {
      throw new Error('JWT_SECRET environment variable is required and must be at least 16 characters');
    }
  }

  const corsRaw = process.env.CORS_ALLOWED_ORIGINS || 'http://localhost:5173';
  const corsAllowedOrigins = corsRaw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return {
    port: Number.isFinite(port) && port > 0 ? port : 5000,
    nodeEnv,
    databaseUrl,
    databaseSsl,
    jwtSecret: jwtSecret || 'test-only-jwt-secret-key-min-32-chars',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '24h',
    corsAllowedOrigins,
  };
}
