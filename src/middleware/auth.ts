import { NextFunction, Request, Response } from 'express';
import { DbExecutor } from '../db/pool.js';
import { JwtPayload, UserRole } from '../types/domain.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import { verifyAuthToken } from '../utils/jwt.js';

export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}

export function createAuthMiddleware(db: DbExecutor, jwtSecret: string) {
  return async function authenticateJwt(
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ) {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new UnauthorizedError('Missing or invalid Authorization header');
      }

      const token = authHeader.slice('Bearer '.length).trim();
      if (!token) {
        throw new UnauthorizedError('Authentication token is missing');
      }

      const payload = verifyAuthToken(token, jwtSecret);

      // Verify user still exists and use authoritative role from database
      const userResult = await db.query<{
        id: string;
        email: string;
        name: string;
        role: UserRole;
      }>('SELECT id, email, name, role FROM users WHERE id = $1', [payload.sub]);

      const dbUser = userResult.rows[0];
      if (!dbUser) {
        throw new UnauthorizedError('User account no longer exists');
      }

      req.user = {
        sub: dbUser.id,
        email: dbUser.email,
        name: dbUser.name,
        role: dbUser.role,
      };

      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return function roleGuard(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ForbiddenError(
          `Access denied. Required role: ${allowedRoles.join(' or ')}`
        )
      );
    }

    next();
  };
}
