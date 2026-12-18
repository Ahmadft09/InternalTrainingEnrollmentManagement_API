import { NextFunction, Request, Response } from 'express';
import { UserModel } from '../models/User.js';
import { JwtPayload, UserRole } from '../types/domain.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import { verifyAuthToken } from '../utils/jwt.js';

export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}

export function createAuthMiddleware(jwtSecret: string) {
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

      const dbUser = await UserModel.findById(payload.sub)
        .select('email name role')
        .lean<{ _id: unknown; email: string; name: string; role: UserRole }>();

      if (!dbUser) {
        throw new UnauthorizedError('User account no longer exists');
      }

      req.user = {
        sub: String(dbUser._id),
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
