import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest, requireRole } from '../middleware/auth.js';
import { EnrollmentService } from '../services/enrollmentService.js';
import {
  createEnrollmentSchema,
  updateEnrollmentStatusSchema,
} from '../validators/schemas.js';

export function createEnrollmentRouter(
  enrollmentService: EnrollmentService,
  authenticateJwt: RequestHandler
) {
  const router = Router();

  router.use(authenticateJwt);

  router.post('/', requireRole('EMPLOYEE'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = createEnrollmentSchema.parse(req.body);
      const enrollment = await enrollmentService.enrollInTraining(
        req.user!,
        parsed.trainingId,
        parsed.notes
      );
      res.status(201).json({
        success: true,
        message: 'Successfully enrolled in training program',
        data: { enrollment },
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/my', requireRole('EMPLOYEE'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const enrollments = await enrollmentService.getMyEnrollments(req.user!);
      res.status(200).json({
        success: true,
        data: { enrollments },
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch(
    '/:id/cancel',
    requireRole('EMPLOYEE'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const enrollment = await enrollmentService.cancelMyEnrollment(
          String(req.params.id),
          req.user!
        );
        res.status(200).json({
          success: true,
          message: 'Enrollment cancelled successfully',
          data: { enrollment },
        });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get('/trainer', requireRole('TRAINER'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const trainingId =
        typeof req.query.trainingId === 'string' && req.query.trainingId
          ? req.query.trainingId
          : undefined;
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;

      const enrollments = await enrollmentService.getTrainerEnrollmentsOverview(req.user!, {
        trainingId,
        status,
      });

      res.status(200).json({
        success: true,
        data: { enrollments },
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch(
    '/:id/status',
    requireRole('TRAINER'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = updateEnrollmentStatusSchema.parse(req.body);
        const enrollment = await enrollmentService.updateEnrollmentStatus(
          String(req.params.id),
          req.user!,
          parsed.status
        );
        res.status(200).json({
          success: true,
          message: 'Enrollment status updated successfully',
          data: { enrollment },
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
