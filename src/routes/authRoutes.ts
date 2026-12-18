import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { AuthService } from '../services/authService.js';
import { loginSchema, registerSchema } from '../validators/schemas.js';

export function createAuthRouter(
  authService: AuthService,
  authenticateJwt: RequestHandler,
  authLimiter: RequestHandler
) {
  const router = Router();

  router.post('/register', authLimiter, async (req, res, next) => {
    try {
      const parsed = registerSchema.parse(req.body);
      const result = await authService.register(parsed);
      res.status(201).json({
        success: true,
        message: 'Registration successful',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/login', authLimiter, async (req, res, next) => {
    try {
      const parsed = loginSchema.parse(req.body);
      const result = await authService.login(parsed);
      res.status(200).json({
        success: true,
        message: 'Login successful',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/me', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = await authService.getProfile(req.user!.sub);
      res.status(200).json({
        success: true,
        data: { user },
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
