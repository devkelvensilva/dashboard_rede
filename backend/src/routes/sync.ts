import { Router } from 'express';
import type { RowDataPacket } from 'mysql2';
import { pool } from '../db';
import { ah } from '../lib/http';
import { runSync } from '../services/sync';

const r = Router();

r.post('/run', ah(async (_req, res) => {
  res.json(await runSync('manual'));
}));

r.get('/logs', ah(async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT * FROM sync_logs ORDER BY id DESC LIMIT 20');
  res.json(rows);
}));

export default r;
