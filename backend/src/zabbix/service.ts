import type { RowDataPacket } from 'mysql2';
import { pool } from '../db';
import { decrypt } from '../lib/crypto';
import { HttpError } from '../lib/http';
import { AuthMode, ResolvedMode, ZabbixClient } from './client';

export interface ConfigRow extends RowDataPacket {
  id: number;
  url: string;
  token_enc: string;
  auth_mode: AuthMode;
  resolved_mode: ResolvedMode;
  verify_tls: number;
  api_version: string | null;
  sync_enabled: number;
  sync_interval_sec: number;
  last_sync_at: Date | null;
}

export async function loadConfig(): Promise<ConfigRow | null> {
  const [rows] = await pool.query<ConfigRow[]>('SELECT * FROM zabbix_configs WHERE is_active = 1 ORDER BY id LIMIT 1');
  return rows[0] ?? null;
}

export async function getClient(): Promise<ZabbixClient> {
  const c = await loadConfig();
  if (!c) throw new HttpError(400, 'Zabbix não configurado. Abra "Configuração" e salve URL + Token.');
  return new ZabbixClient({
    endpoint: c.url,
    token: decrypt(c.token_enc),
    mode: c.resolved_mode,
    verifyTls: !!c.verify_tls,
  });
}
