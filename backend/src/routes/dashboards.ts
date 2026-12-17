import { Router } from 'express';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { z } from 'zod';
import { pool } from '../db';
import { ah, HttpError } from '../lib/http';
import { runSync } from '../services/sync';

export const dashboards = Router();
export const widgets = Router();

const widgetType = z.enum(['kpi', 'timeseries', 'table', 'triggers', 'gauge']);
type WType = z.infer<typeof widgetType>;

const widgetConfig = z.object({
  source: z.enum(['zabbix', 'mysql', 'both']).default('zabbix'),
  items: z
    .array(
      z.object({
        itemid: z.string().regex(/^\d+$/),
        name: z.string().optional(),
        host: z.string().optional(),
        units: z.string().optional(),
        key_: z.string().optional(),
        format: z.enum(['auto', 'number', 'uptime', 'uptime_cs', 'duration', 'bytes', 'bps', 'percent', 'unixtime']).optional(),
      }),
    )
    .max(20)
    .default([]),
  range: z.number().int().min(60).max(31 * 86400).default(3600),
  chartStyle: z.enum(['line', 'area']).default('line'),
  min: z.number().default(0),
  max: z.number().default(100),
  hostids: z.array(z.string().regex(/^\d+$/)).max(50).default([]),
  minSeverity: z.number().int().min(0).max(5).default(0),
});

const widgetBase = z.object({
  title: z.string().trim().min(1).max(120),
  type: widgetType,
  config: widgetConfig.default({}),
  refresh_sec: z.number().int().min(5).max(86400).default(30),
});

const defaultSize: Record<WType, { w: number; h: number }> = {
  kpi: { w: 3, h: 2 },
  gauge: { w: 3, h: 3 },
  timeseries: { w: 6, h: 4 },
  table: { w: 6, h: 4 },
  triggers: { w: 6, h: 4 },
};

const parseCfg = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);
const serialize = (r: RowDataPacket) => ({ ...r, config: parseCfg(r.config) });

function validateItems(type: WType, cfg: z.infer<typeof widgetConfig>) {
  if (type !== 'triggers' && cfg.items.length === 0) throw new HttpError(400, 'Selecione ao menos um item do Zabbix');
  if ((type === 'kpi' || type === 'gauge') && cfg.items.length !== 1) throw new HttpError(400, 'Este widget usa exatamente 1 item');
}

const syncIfSaved = (cfg: z.infer<typeof widgetConfig>) => {
  if (cfg.source !== 'zabbix') void runSync('widget').catch((e) => console.error('[sync]', e));
};

// ---------- Dashboards ----------
dashboards.get('/', ah(async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT d.id, d.name, d.description, d.created_at, d.updated_at,
            (SELECT COUNT(*) FROM dashboard_widgets w WHERE w.dashboard_id = d.id) AS widget_count
       FROM dashboards d ORDER BY d.name`,
  );
  res.json(rows.map((r) => ({ ...r, widget_count: Number(r.widget_count) })));
}));

dashboards.post('/', ah(async (req, res) => {
  const b = z.object({ name: z.string().trim().min(1).max(120), description: z.string().max(500).optional() }).parse(req.body);
  const [r] = await pool.query<ResultSetHeader>('INSERT INTO dashboards (name, description) VALUES (?, ?)', [b.name, b.description ?? null]);
  res.status(201).json({ id: r.insertId, name: b.name, description: b.description ?? null, widgets: [] });
}));

dashboards.get('/:id', ah(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const [d] = await pool.query<RowDataPacket[]>('SELECT * FROM dashboards WHERE id = ?', [id]);
  if (!d[0]) throw new HttpError(404, 'Dashboard não encontrado');
  const [w] = await pool.query<RowDataPacket[]>('SELECT * FROM dashboard_widgets WHERE dashboard_id = ? ORDER BY y, x, id', [id]);
  res.json({ ...d[0], widgets: w.map(serialize) });
}));

dashboards.put('/:id', ah(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const b = z.object({ name: z.string().trim().min(1).max(120), description: z.string().max(500).nullish() }).parse(req.body);
  const [r] = await pool.query<ResultSetHeader>('UPDATE dashboards SET name=?, description=? WHERE id=?', [b.name, b.description ?? null, id]);
  if (!r.affectedRows) throw new HttpError(404, 'Dashboard não encontrado');
  res.json({ id, name: b.name, description: b.description ?? null });
}));

dashboards.delete('/:id', ah(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const [r] = await pool.query<ResultSetHeader>('DELETE FROM dashboards WHERE id = ?', [id]);
  if (!r.affectedRows) throw new HttpError(404, 'Dashboard não encontrado');
  res.status(204).end();
}));

// Persiste o layout exato (x, y, w, h) de todos os widgets de uma vez
dashboards.put('/:id/layout', ah(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const b = z
    .object({
      items: z
        .array(z.object({ id: z.number().int(), x: z.number().int().min(0), y: z.number().int().min(0), w: z.number().int().min(1).max(24), h: z.number().int().min(1).max(100) }))
        .max(200),
    })
    .parse(req.body);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const i of b.items) {
      await conn.query('UPDATE dashboard_widgets SET x=?, y=?, w=?, h=? WHERE id=? AND dashboard_id=?', [i.x, i.y, i.w, i.h, i.id, id]);
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  res.json({ saved: true });
}));

dashboards.post('/:id/widgets', ah(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const b = widgetBase.parse(req.body);
  validateItems(b.type, b.config);
  const [d] = await pool.query<RowDataPacket[]>('SELECT id FROM dashboards WHERE id = ?', [id]);
  if (!d[0]) throw new HttpError(404, 'Dashboard não encontrado');
  const [m] = await pool.query<RowDataPacket[]>('SELECT COALESCE(MAX(y + h), 0) AS bottom FROM dashboard_widgets WHERE dashboard_id = ?', [id]);
  const size = defaultSize[b.type];
  const [r] = await pool.query<ResultSetHeader>(
    'INSERT INTO dashboard_widgets (dashboard_id, title, type, config, refresh_sec, x, y, w, h) VALUES (?,?,?,?,?,?,?,?,?)',
    [id, b.title, b.type, JSON.stringify(b.config), b.refresh_sec, 0, Number(m[0].bottom), size.w, size.h],
  );
  syncIfSaved(b.config);
  const [w] = await pool.query<RowDataPacket[]>('SELECT * FROM dashboard_widgets WHERE id = ?', [r.insertId]);
  res.status(201).json(serialize(w[0]));
}));

// ---------- Widgets ----------
widgets.put('/:id', ah(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const b = widgetBase.parse(req.body);
  validateItems(b.type, b.config);
  const [r] = await pool.query<ResultSetHeader>(
    'UPDATE dashboard_widgets SET title=?, type=?, config=?, refresh_sec=? WHERE id=?',
    [b.title, b.type, JSON.stringify(b.config), b.refresh_sec, id],
  );
  if (!r.affectedRows) throw new HttpError(404, 'Widget não encontrado');
  syncIfSaved(b.config);
  const [w] = await pool.query<RowDataPacket[]>('SELECT * FROM dashboard_widgets WHERE id = ?', [id]);
  res.json(serialize(w[0]));
}));

widgets.delete('/:id', ah(async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  await pool.query('DELETE FROM dashboard_widgets WHERE id = ?', [id]);
  res.status(204).end();
}));
