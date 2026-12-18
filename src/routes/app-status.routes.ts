import { Router } from 'express';
import { getAppStatus } from '../services/maintenance.service';

const router = Router();

router.get('/app-status', async (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  try {
    res.json({ status: 'success', data: await getAppStatus(true) });
  } catch (error) {
    next(error);
  }
});

export default router;
