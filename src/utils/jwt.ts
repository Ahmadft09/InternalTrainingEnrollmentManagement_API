import jwt, { SignOptions } from 'jsonwebtoken';
import { JwtPayload } from '../types/domain.js';
import { UnauthorizedError } from './errors.js';

export function signAuthToken(payload: JwtPayload, secret: string, expiresIn: string): string {
  const options: SignOptions = {
    expiresIn: expiresIn as SignOptions['expiresIn'],
  };
  return jwt.sign(payload, secret, options);
}

export function verifyAuthToken(token: string, secret: string): JwtPayload {
  try {
    const decoded = jwt.verify(token, secret) as jwt.JwtPayload;
    if (!decoded || typeof decoded.sub !== 'string' || !decoded.email || !decoded.role) {
      throw new UnauthorizedError('Invalid authentication token');
    }
    return {
      sub: decoded.sub,
      email: String(decoded.email),
      role: decoded.role,
      name: String(decoded.name || ''),
    };
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw error;
    }
    throw new UnauthorizedError('Invalid or expired authentication token');
  }
}
