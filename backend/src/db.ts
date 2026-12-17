import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import { config } from './config';

export const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: 10,
  charset: 'utf8mb4',
  supportBigNumbers: true,
  bigNumberStrings: true, // BIGINT (itemid/hostid/COUNT) sempre como string
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitForDb(retries = 30): Promise<void> {
  for (let i = 1; i <= retries; i++) {
    try {
      await ensureDatabase();
      await pool.query('SELECT 1');
      return;
    } catch (e) {
      console.log(`[db] aguardando MySQL (${i}/${retries}): ${(e as Error).message}`);
      await sleep(2000);
    }
  }
  throw new Error('Não foi possível conectar ao MySQL. Verifique DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME.');
}

/** Cria o banco se não existir (exige privilégio CREATE; sem ele, crie manualmente). */
async function ensureDatabase(): Promise<void> {
  const { database, ...noDb } = config.db;
  const conn = await mysql.createConnection(noDb);
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${database.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  } finally {
    await conn.end();
  }
}

export async function migrate(): Promise<void> {
  const sql = fs.readFileSync(path.resolve(__dirname, '../sql/schema.sql'), 'utf8');
  const conn = await mysql.createConnection({ ...config.db, multipleStatements: true });
  try {
    await conn.query(sql);
    console.log('[db] schema verificado/aplicado');
  } finally {
    await conn.end();
  }
}
