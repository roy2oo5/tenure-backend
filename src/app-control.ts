import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler } from './middlewares/error.middleware';
import adminSettingsRoutes from './routes/admin-settings.routes';
import appStatusRoutes from './routes/app-status.routes';
import { logger } from './utils/logger';

const app = express();
app.use(helmet(), cors(), express.json({ limit: '10kb' }));
app.get('/api/health', (_req, res) => res.sendStatus(200));
app.use('/api', appStatusRoutes);
app.use('/api/admin', adminSettingsRoutes);
app.use(errorHandler);

app.listen(env.PORT, () => logger.info(`App control service listening on port ${env.PORT}`));
