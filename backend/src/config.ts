import path from 'path';
import dotenv from 'dotenv';

// .env na raiz do projeto (dev local) e/ou variáveis do ambiente (Docker)
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

export const config = {
  port: Number(process.env.PORT ?? 3001),
  db: {
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME ?? 'zabbix_dashboard',
  },
  appSecret: process.env.APP_SECRET ?? '',
  corsOrigin: process.env.CORS_ORIGIN ?? '',
  retentionDays: Number(process.env.RETENTION_DAYS ?? 30),
};
