import { Router } from 'express';
import type { RowDataPacket } from 'mysql2';
import { z } from 'zod';
import { pool } from '../db';
import { ah, parseIdList } from '../lib/http';
import { bucketFor, bucketize } from '../lib/series';
import { fetchHistory, getItems } from '../zabbix/queries';
import { getClient } from '../zabbix/service';

const r = Router();
const source = z.enum(['zabbix', 'mysql', 'both']).default('zabbix');

interface SeriesOut {
  itemid: string;
  name: string;
  host: string;
  units: string;
  points: [number, number][];
}
interface LatestOut {
  itemid: string;
  hostid: string;
  name: string;
  host: string;
  key_: string;
  units: string;
  value: string | null;
  clock: number;
}

// ---------- Zabbix ao vivo ----------
async function historyZabbix(ids: string[], range: number): Promise<SeriesOut[]> {
  const c = await getClient();
  const items = await getItems(c, ids);
  const now = Math.floor(Date.now() / 1000);
  const hist = await fetchHistory(c, items, now - range, now, 'DESC');
  const bucket = bucketFor(range);
  return items.map((i) => ({
    itemid: i.itemid,
    name: i.name,
    host: i.hosts?.[0]?.name ?? '',
    units: i.units,
    points: bucketize(hist.get(i.itemid) ?? [], bucket),
  }));
}

async function latestZabbix(ids: string[]): Promise<LatestOut[]> {
  const items = await getItems(await getClient(), ids);
  return items.map((i) => ({
    itemid: i.itemid,
    hostid: i.hostid,
    name: i.name,
    host: i.hosts?.[0]?.name ?? '',
    key_: i.key_,
    units: i.units,
    value: i.lastvalue ?? null,
    clock: Number(i.lastclock) || 0,
  }));
}

// ---------- Dados salvos no MySQL ----------
async function historyMysql(ids: string[], range: number): Promise<SeriesOut[]> {
  const now = Math.floor(Date.now() / 1000);
  const [meta] = await pool.query<RowDataPacket[]>('SELECT * FROM zabbix_items WHERE itemid IN (?)', [ids]);
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT itemid, clock, value FROM zabbix_history WHERE itemid IN (?) AND clock BETWEEN ? AND ? ORDER BY clock',
    [ids, now - range, now],
  );
  const by = new Map<string, [number, number][]>();
  for (const x of rows) {
    const k = String(x.itemid);
    (by.get(k) ?? by.set(k, []).get(k)!).push([Number(x.clock), Number(x.value)]);
  }
  const bucket = bucketFor(range);
  return ids.map((id) => {
    const m = meta.find((x) => String(x.itemid) === id);
    return {
      itemid: id,
      name: m?.name ?? `item ${id}`,
      host: m?.host_name ?? '',
      units: m?.units ?? '',
      points: bucketize(by.get(id) ?? [], bucket),
    };
  });
}

async function latestMysql(ids: string[]): Promise<LatestOut[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT s.itemid, s.hostid, s.lastvalue, s.lastclock, i.name, i.host_name, i.key_, i.units
       FROM metric_snapshots s
       JOIN (SELECT itemid, MAX(id) AS mid FROM metric_snapshots WHERE itemid IN (?) GROUP BY itemid) m ON s.id = m.mid
       LEFT JOIN zabbix_items i ON i.itemid = s.itemid`,
    [ids],
  );
  return rows.map((x) => ({
    itemid: String(x.itemid),
    hostid: String(x.hostid),
    name: x.name ?? `item ${x.itemid}`,
    host: x.host_name ?? '',
    key_: x.key_ ?? '',
    units: x.units ?? '',
    value: x.lastvalue ?? null,
    clock: Number(x.lastclock) || 0,
  }));
}

/** "both": tenta o Zabbix ao vivo e cai para o MySQL se ele estiver indisponível. */
async function withSource<T>(src: z.infer<typeof source>, live: () => Promise<T>, saved: () => Promise<T>) {
  if (src === 'zabbix') return { source_used: 'zabbix' as const, data: await live() };
  if (src === 'mysql') return { source_used: 'mysql' as const, data: await saved() };
  try {
    return { source_used: 'zabbix' as const, data: await live() };
  } catch (e) {
    return { source_used: 'mysql' as const, data: await saved(), warning: `Zabbix indisponível (${(e as Error).message}); exibindo dados salvos.` };
  }
}

r.get('/history', ah(async (req, res) => {
  const q = z
    .object({ range: z.coerce.number().int().min(60).max(31 * 86400).default(3600), source })
    .parse(req.query);
  const ids = parseIdList(req.query.itemids, 20);
  const out = await withSource(q.source, () => historyZabbix(ids, q.range), () => historyMysql(ids, q.range));
  res.json({ source_used: out.source_used, warning: 'warning' in out ? out.warning : undefined, series: out.data });
}));

r.get('/latest', ah(async (req, res) => {
  const q = z.object({ source }).parse(req.query);
  const ids = parseIdList(req.query.itemids, 100);
  const out = await withSource(q.source, () => latestZabbix(ids), () => latestMysql(ids));
  res.json({ source_used: out.source_used, warning: 'warning' in out ? out.warning : undefined, items: out.data });
}));

export default r;
