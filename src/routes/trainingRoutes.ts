import { RequestHandler, Router } from 'express';
import { AuthenticatedRequest, requireRole } from '../middleware/auth.js';
import { EnrollmentService } from '../services/enrollmentService.js';
import { TrainingService } from '../services/trainingService.js';
import { createTrainingSchema, updateTrainingSchema } from '../validators/schemas.js';

export function createTrainingRouter(
  trainingService: TrainingService,
  enrollmentService: EnrollmentService,
  authenticateJwt: RequestHandler
) {
  const router = Router();

  router.use(authenticateJwt);

  router.get('/', async (req: AuthenticatedRequest, res, next) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const mine = req.query.mine === 'true';

      const trainings = await trainingService.listTrainings(req.user!, {
        search,
        category,
        status,
        mine,
      });

      res.status(200).json({
        success: true,
        data: { trainings },
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const training = await trainingService.getTrainingById(String(req.params.id), req.user!);
      res.status(200).json({
        success: true,
        data: { training },
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/', requireRole('TRAINER'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = createTrainingSchema.parse(req.body);
      const training = await trainingService.createTraining(req.user!, parsed);
      res.status(201).json({
        success: true,
        message: 'Training program created successfully',
        data: { training },
      });
    } catch (error) {
      next(error);
    }
  });

  router.put('/:id', requireRole('TRAINER'), async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = updateTrainingSchema.parse(req.body);
      const training = await trainingService.updateTraining(
        String(req.params.id),
        req.user!,
        parsed
      );
      res.status(200).json({
        success: true,
        message: 'Training program updated successfully',
        data: { training },
      });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/:id', requireRole('TRAINER'), async (req: AuthenticatedRequest, res, next) => {
    try {
      await trainingService.deleteTraining(String(req.params.id), req.user!);
      res.status(200).json({
        success: true,
        message: 'Training program deleted successfully',
      });
    } catch (error) {
      next(error);
    }
  });

  router.get(
    '/:id/enrollments',
    requireRole('TRAINER'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await enrollmentService.getTrainingEnrollments(
          String(req.params.id),
          req.user!
        );
        res.status(200).json({
          success: true,
          data: result,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
