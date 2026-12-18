import dotenv from 'dotenv';

dotenv.config();

export interface AppConfig {
  port: number;
  nodeEnv: string;
  mongodbUri: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  corsAllowedOrigins: string[];
}

/**
 * Normalizes MongoDB connection URIs by percent-encoding unencoded `@` characters
 * in the password segment if present.
 */
export function normalizeMongoUri(rawUri: string): string {
  const trimmed = rawUri.trim();
  const schemeEnd = trimmed.indexOf('://');
  if (schemeEnd === -1) return trimmed;

  const afterScheme = trimmed.slice(schemeEnd + 3);
  const slashIdx = afterScheme.indexOf('/');
  const authority = slashIdx === -1 ? afterScheme : afterScheme.slice(0, slashIdx);
  const rest = slashIdx === -1 ? '' : afterScheme.slice(slashIdx);

  const lastAt = authority.lastIndexOf('@');
  if (lastAt === -1) return trimmed;

  const userInfo = authority.slice(0, lastAt);
  const host = authority.slice(lastAt + 1);
  const colonIdx = userInfo.indexOf(':');
  if (colonIdx === -1) return trimmed;

  const user = userInfo.slice(0, colonIdx);
  const pass = userInfo.slice(colonIdx + 1);
  const encodedPass = pass.includes('@') ? pass.replaceAll('@', '%40') : pass;

  return `${trimmed.slice(0, schemeEnd + 3)}${user}:${encodedPass}@${host}${rest}`;
}

export function loadConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const port = Number(process.env.PORT || 5000);
  const rawMongoUri = process.env.MONGODB_URI || '';
  const jwtSecret = process.env.JWT_SECRET || '';

  if (nodeEnv !== 'test') {
    if (!rawMongoUri) {
      throw new Error('MONGODB_URI environment variable is required');
    }
    if (!jwtSecret || jwtSecret.length < 16) {
      throw new Error(
        'JWT_SECRET environment variable is required and must be at least 16 characters'
      );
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
    mongodbUri: rawMongoUri ? normalizeMongoUri(rawMongoUri) : '',
    jwtSecret: jwtSecret || 'test-only-jwt-secret-key-min-32-chars',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '24h',
    corsAllowedOrigins,
  };
}
