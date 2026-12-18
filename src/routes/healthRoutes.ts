import { Router } from 'express';
import { DbExecutor } from '../db/pool.js';

export function createHealthRouter(db: DbExecutor) {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      await db.query('SELECT 1 AS ok');
      res.status(200).json({
        success: true,
        status: 'ok',
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
