import { Router } from 'express';
import { pingMongo } from '../db/mongo.js';

export function createHealthRouter() {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      const connected = await pingMongo();
      if (!connected) {
        return res.status(503).json({
          success: false,
          status: 'degraded',
          database: 'disconnected',
          timestamp: new Date().toISOString(),
        });
      }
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
