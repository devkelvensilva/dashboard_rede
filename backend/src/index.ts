import cors from 'cors';
import express from 'express';
import { config } from './config';
import { migrate, pool, waitForDb } from './db';
import { ah, errorHandler } from './lib/http';
import configRoutes from './routes/config';
import { dashboards, widgets } from './routes/dashboards';
import metricsRoutes from './routes/metrics';
import syncRoutes from './routes/sync';
import zabbixRoutes from './routes/zabbix';
import { startScheduler } from './services/sync';

async function main() {
  if (config.appSecret.length < 16) {
    console.error('APP_SECRET ausente ou curto (mín. 16 caracteres). Gere com: openssl rand -hex 32');
    process.exit(1);
  }
  await waitForDb();
  await migrate();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  if (config.corsOrigin) app.use(cors({ origin: config.corsOrigin.split(',').map((s) => s.trim()) }));

  app.get('/api/health', ah(async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  }));
  app.use('/api/config', configRoutes);
  app.use('/api/zabbix', zabbixRoutes);
  app.use('/api/metrics', metricsRoutes);
  app.use('/api/dashboards', dashboards);
  app.use('/api/widgets', widgets);
  app.use('/api/sync', syncRoutes);
  app.use(errorHandler);

  app.listen(config.port, () => console.log(`[api] http://0.0.0.0:${config.port}`));
  startScheduler();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
