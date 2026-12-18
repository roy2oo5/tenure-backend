import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { platformPrisma } from '../config/database';
import { env } from '../config/env';
import { getAppStatus, updateAppStatus } from '../services/maintenance.service';
import { AppError } from '../utils/app-error';

const router = Router();

const credentials = z.object({
  username: z.string().trim().min(1).max(100),
  password: z
    .string()
    .min(1)
    .refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
});

const maintenanceSettings = z
  .object({
    maintenanceMode: z.boolean(),
  })
  .strict()
  .or(
    z
      .object({
        maintenanceMessage: z.string().trim().min(1).max(500),
      })
      .strict(),
  );

const androidUpdateSettings = z
  .object({
    minAndroidVersion: z
      .string()
      .trim()
      .regex(/^\d{1,9}\.\d{1,9}\.\d{1,9}$/),
    forceUpdate: z.boolean(),
  })
  .strict();

router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.post(
  '/login',
  rateLimit({
    windowMs: 15 * 60_000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: 'Too many sign-in attempts. Please try again in 15 minutes.' },
  }),
  async (req, res, next) => {
    try {
      const { ADMIN_USERNAME, ADMIN_PASSWORD_HASH } = env;
      if (!ADMIN_USERNAME || !ADMIN_PASSWORD_HASH) {
        throw new AppError('Admin sign-in is unavailable.', 503);
      }
      const parsed = credentials.safeParse(req.body);
      if (!parsed.success) throw new AppError('Invalid username or password.', 401);

      const { username, password } = parsed.data;
      const passwordMatches = await bcrypt.compare(password, ADMIN_PASSWORD_HASH);
      if (username !== ADMIN_USERNAME || !passwordMatches) {
        throw new AppError('Invalid username or password.', 401);
      }

      const session = await platformPrisma.adminSession.create({
        data: { username, expiresAt: new Date(Date.now() + 8 * 60 * 60_000) },
      });
      res.json({ data: { token: session.id } });
    } catch (error) {
      next(error);
    }
  },
);

router.use(async (req, res, next) => {
  try {
    const match = /^Bearer ([0-9a-f-]{36})$/i.exec(req.get('authorization') ?? '');
    const session =
      env.ADMIN_USERNAME && env.ADMIN_PASSWORD_HASH && match
        ? await platformPrisma.adminSession.findUnique({ where: { id: match[1] } })
        : null;
    if (
      !session ||
      session.username !== env.ADMIN_USERNAME ||
      session.revokedAt ||
      session.expiresAt <= new Date()
    ) {
      throw new AppError('Your admin session has expired. Sign in again.', 401);
    }
    res.locals.adminSessionId = session.id;
    next();
  } catch (error) {
    next(error);
  }
});

router.post('/logout', async (_req, res, next) => {
  try {
    await platformPrisma.adminSession.update({
      where: { id: res.locals.adminSessionId },
      data: { revokedAt: new Date() },
    });
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});

router.get('/settings', async (_req, res, next) => {
  try {
    res.json({ data: await getAppStatus(true) });
  } catch (error) {
    next(error);
  }
});

router.patch('/settings', async (req, res, next) => {
  try {
    const parsed = maintenanceSettings.or(androidUpdateSettings).safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        'Enter a valid maintenance setting or Android version such as 1.2.3.',
        400,
      );
    }
    res.json({ data: await updateAppStatus(parsed.data) });
  } catch (error) {
    next(error);
  }
});

export default router;
