import express from 'express';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import { platformPrisma } from '@/config/database';
import { errorHandler } from '@/middlewares/error.middleware';
import { enforceMaintenanceMode } from '@/middlewares/maintenance.middleware';
import adminSettingsRoutes from '@/routes/admin-settings.routes';
import appStatusRoutes from '@/routes/app-status.routes';

const app = express();
app.use(express.json());
app.use('/api', enforceMaintenanceMode);
app.use('/api/admin', adminSettingsRoutes);
app.use('/api', appStatusRoutes);
app.get('/api/private', (_req, res) => res.sendStatus(200));
app.use(errorHandler);

vi.mock('@/config/env', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/config/env')>();
  return {
    env: {
      ...original.env,
      ADMIN_USERNAME: 'operator',
      ADMIN_PASSWORD_HASH: await (await import('bcryptjs')).default.hash('test-password', 4),
    },
  };
});

test('only admin sessions can change live platform settings during maintenance', async () => {
  let settings = {
    id: 1,
    maintenanceMode: false,
    maintenanceMessage: 'Try again later.',
    minIosVersion: '1.0.0',
    minAndroidVersion: '1.0.0',
    appStoreUrl: '',
    playStoreUrl: '',
    forceUpdate: false,
    requireAadhaar: true,
    requireLivePhoto: false,
    updatedAt: new Date(),
  };
  const session = {
    id: '200b7a6b-c88e-4000-8268-b8b95dd0d2fe',
    username: 'operator',
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null as Date | null,
    createdAt: new Date(),
  };
  vi.spyOn(platformPrisma.platformSettings, 'findUniqueOrThrow').mockImplementation(
    () =>
      Promise.resolve(settings) as ReturnType<
        typeof platformPrisma.platformSettings.findUniqueOrThrow
      >,
  );
  vi.spyOn(platformPrisma.platformSettings, 'update').mockImplementation(({ data }) => {
    settings = { ...settings, ...data } as typeof settings;
    return Promise.resolve(settings) as ReturnType<typeof platformPrisma.platformSettings.update>;
  });
  vi.spyOn(platformPrisma.adminSession, 'create').mockResolvedValue(session);
  vi.spyOn(platformPrisma.adminSession, 'findUnique').mockResolvedValue(session);
  vi.spyOn(platformPrisma.adminSession, 'update').mockImplementation(() => {
    session.revokedAt = new Date();
    return Promise.resolve(session) as ReturnType<typeof platformPrisma.adminSession.update>;
  });

  await request(app).patch('/api/admin/settings').send({ maintenanceMode: true }).expect(401);
  const login = await request(app)
    .post('/api/admin/login')
    .send({ username: 'operator', password: 'test-password' })
    .expect(200);
  const authorization = `Bearer ${login.body.data.token}`;

  await request(app)
    .patch('/api/admin/settings')
    .set('Authorization', authorization)
    .send({ maintenanceMode: true })
    .expect(200);
  const on = await request(app)
    .get('/api/app-status')
    .expect('Cache-Control', 'no-store')
    .expect(200);
  expect(on.body.data.maintenanceMode).toBe(true);
  await request(app).get('/api/private').expect(503);

  await request(app)
    .patch('/api/admin/settings')
    .set('Authorization', authorization)
    .send({ minAndroidVersion: 'invalid', forceUpdate: true })
    .expect(400);
  await request(app)
    .patch('/api/admin/settings')
    .set('Authorization', authorization)
    .send({ minAndroidVersion: '1.2.0', forceUpdate: true })
    .expect(200);

  await request(app)
    .patch('/api/admin/settings')
    .set('Authorization', authorization)
    .send({ maintenanceMode: false })
    .expect(200);
  const off = await request(app).get('/api/app-status').expect(200);
  expect(off.body.data).toMatchObject({
    maintenanceMode: false,
    forceUpdate: true,
    minAndroidVersion: '1.2.0',
  });
  await request(app).get('/api/private').expect(200);
  await request(app).post('/api/admin/logout').set('Authorization', authorization).expect(204);
  await request(app).get('/api/admin/settings').set('Authorization', authorization).expect(401);
});
