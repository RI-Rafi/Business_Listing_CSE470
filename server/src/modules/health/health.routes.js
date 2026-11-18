import { Router } from 'express';
import { query } from '../../config/database.js';

const router = Router();

router.get('/', async (_request, response, next) => {
  try {
    const result = await query('SELECT NOW() AS database_time');
    response.json({
      status: 'ok',
      database: 'connected',
      databaseTime: result.rows[0].database_time,
    });
  } catch (error) {
    next(error);
  }
});

export default router;

