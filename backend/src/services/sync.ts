import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { config } from '../config';
import { pool } from '../db';
import { chunk } from '../lib/http';
import { fetchHistory, getItems, isNumericType, ZItem } from '../zabbix/queries';
import { getClient, loadConfig } from '../zabbix/service';

const BACKFILL_SEC = 24 * 3600; // primeira coleta de cada item
let running = false;

export interface SyncResult {
  status: 'success' | 'error' | 'skipped';
  items: number;
  historyRows: number;
  message: string;
}

/** Itens a coletar = todos os itens de widgets com origem "mysql" ou "both". */
export async function collectItemIds(): Promise<string[]> {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT config FROM dashboard_widgets');
  const ids = new Set<string>();
  for (const r of rows) {
    const cfg = typeof r.config === 'string' ? JSON.parse(r.config) : r.config;
    if (cfg?.source === 'mysql' || cfg?.source === 'both') {
      for (const it of cfg.items ?? []) if (/^\d+$/.test(it.itemid)) ids.add(it.itemid);
    }
  }
  return [...ids];
}

async function finish(id: number, status: 'success' | 'error', items: number, rows: number, message: string) {
  await pool.query(
    'UPDATE sync_logs SET status=?, items_synced=?, history_rows=?, message=?, finished_at=NOW() WHERE id=?',
    [status, items, rows, message.slice(0, 2000), id],
  );
}

export async function runSync(trigger: 'manual' | 'scheduled' | 'widget'): Promise<SyncResult> {
  if (running) return { status: 'skipped', items: 0, historyRows: 0, message: 'Sincronização já em andamento' };
  running = true;
  const [ins] = await pool.query<ResultSetHeader>("INSERT INTO sync_logs (trigger_type, status) VALUES (?, 'running')", [trigger]);
  const logId = ins.insertId;
  try {
    const itemIds = await collectItemIds();
    if (!itemIds.length) {
      const message = 'Nenhum widget com origem MySQL/ambos — nada a sincronizar';
      await finish(logId, 'success', 0, 0, message);
      return { status: 'success', items: 0, historyRows: 0, message };
    }

    const client = await getClient();
    const items: ZItem[] = [];
    for (const part of chunk(itemIds, 100)) items.push(...(await getItems(client, part)));

    // metadados + snapshot do último valor
    for (const part of chunk(items, 200)) {
      await pool.query(
        `INSERT INTO zabbix_items (itemid, hostid, host_name, name, key_, units, value_type) VALUES ?
         ON DUPLICATE KEY UPDATE hostid=VALUES(hostid), host_name=VALUES(host_name), name=VALUES(name),
           key_=VALUES(key_), units=VALUES(units), value_type=VALUES(value_type)`,
        [part.map((i) => [i.itemid, i.hostid, i.hosts?.[0]?.name ?? '', i.name, i.key_, i.units, Number(i.value_type)])],
      );
      await pool.query('INSERT INTO metric_snapshots (itemid, hostid, lastvalue, lastclock) VALUES ?', [
        part.map((i) => [i.itemid, i.hostid, i.lastvalue, Number(i.lastclock) || 0]),
      ]);
    }

    // histórico incremental (só tipos numéricos)
    const numeric = items.filter((i) => isNumericType(i.value_type));
    let historyRows = 0;
    if (numeric.length) {
      const now = Math.floor(Date.now() / 1000);
      const ids = numeric.map((i) => i.itemid);
      const [maxRows] = await pool.query<RowDataPacket[]>(
        'SELECT itemid, MAX(clock) AS last FROM zabbix_history WHERE itemid IN (?) GROUP BY itemid',
        [ids],
      );
      const last = new Map<string, number>(maxRows.map((r) => [String(r.itemid), Number(r.last)]));
      const from = new Map<string, number>(ids.map((id) => [id, last.has(id) ? last.get(id)! + 1 : now - BACKFILL_SEC]));
      for (const part of chunk(numeric, 25)) {
        const hist = await fetchHistory(client, part, from, now, 'ASC');
        const rows: [string, number, number][] = [];
        for (const [itemid, pts] of hist) for (const [t, v] of pts) if (t >= (from.get(itemid) ?? 0)) rows.push([itemid, t, v]);
        for (const batch of chunk(rows, 2000)) {
          const [r] = await pool.query<ResultSetHeader>('INSERT IGNORE INTO zabbix_history (itemid, clock, value) VALUES ?', [batch]);
          historyRows += r.affectedRows;
        }
      }
    }

    // retenção
    const days = Math.max(1, config.retentionDays);
    await pool.query('DELETE FROM zabbix_history WHERE clock < UNIX_TIMESTAMP() - ?', [days * 86400]);
    await pool.query('DELETE FROM metric_snapshots WHERE captured_at < NOW() - INTERVAL ? DAY', [days]);
    await pool.query('DELETE FROM sync_logs WHERE started_at < NOW() - INTERVAL 90 DAY');
    await pool.query('UPDATE zabbix_configs SET last_sync_at = NOW() WHERE is_active = 1');

    const message = `${items.length} itens, ${historyRows} novos pontos de histórico`;
    await finish(logId, 'success', items.length, historyRows, message);
    return { status: 'success', items: items.length, historyRows, message };
  } catch (e) {
    const message = (e as Error).message;
    await finish(logId, 'error', 0, 0, message).catch(() => undefined);
    return { status: 'error', items: 0, historyRows: 0, message };
  } finally {
    running = false;
  }
}

/** Verifica a cada 30s se a coleta periódica está habilitada e vencida. */
export function startScheduler() {
  setInterval(async () => {
    try {
      const c = await loadConfig();
      if (!c || !c.sync_enabled) return;
      const [rows] = await pool.query<RowDataPacket[]>(
        'SELECT (last_sync_at IS NULL OR TIMESTAMPDIFF(SECOND, last_sync_at, NOW()) >= sync_interval_sec) AS due FROM zabbix_configs WHERE id = ?',
        [c.id],
      );
      if (Number(rows[0]?.due)) {
        const r = await runSync('scheduled');
        if (r.status === 'error') console.error('[sync] erro:', r.message);
      }
    } catch (e) {
      console.error('[sync] scheduler:', (e as Error).message);
    }
  }, 30_000);
}
