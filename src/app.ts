import cors from 'cors';
import express, { RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { AppConfig } from './config/env.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createEnrollmentRouter } from './routes/enrollmentRoutes.js';
import { createHealthRouter } from './routes/healthRoutes.js';
import { createTrainingRouter } from './routes/trainingRoutes.js';
import { AuthService } from './services/authService.js';
import { EnrollmentService } from './services/enrollmentService.js';
import { TrainingService } from './services/trainingService.js';

export function createApp(config: AppConfig) {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          return callback(null, true);
        }
        const normalized = origin.replace(/\/+$/, '');
        if (config.corsAllowedOrigins.includes(normalized) || config.corsAllowedOrigins.includes('*')) {
          return callback(null, true);
        }
        return callback(new Error(`CORS origin not allowed: ${origin}`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  app.use(express.json({ limit: '1mb' }));

  const authLimiter: RequestHandler =
    config.nodeEnv === 'test'
      ? (_req, _res, next) => next()
      : rateLimit({
          windowMs: 15 * 60 * 1000,
          max: 60,
          standardHeaders: true,
          legacyHeaders: false,
          message: {
            success: false,
            code: 'RATE_LIMITED',
            message: 'Too many authentication attempts. Please try again later.',
          },
        });

  const authenticateJwt = createAuthMiddleware(config.jwtSecret);
  const authService = new AuthService(config.jwtSecret, config.jwtExpiresIn);
  const trainingService = new TrainingService();
  const enrollmentService = new EnrollmentService();

  app.get('/', (_req, res) => {
    res.status(200).json({
      success: true,
      service: 'Internal Training Enrollment Management System API',
      health: '/api/health',
    });
  });

  app.use('/api/health', createHealthRouter());
  app.use('/api/auth', createAuthRouter(authService, authenticateJwt, authLimiter));
  app.use('/api/trainings', createTrainingRouter(trainingService, enrollmentService, authenticateJwt));
  app.use('/api/enrollments', createEnrollmentRouter(enrollmentService, authenticateJwt));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
