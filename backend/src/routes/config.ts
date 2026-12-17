import { Router } from 'express';
import type { ResultSetHeader } from 'mysql2';
import { z } from 'zod';
import { pool } from '../db';
import { decrypt, encrypt } from '../lib/crypto';
import { ah, HttpError } from '../lib/http';
import { normalizeEndpoint, probe, ProbeResult } from '../zabbix/client';
import { loadConfig } from '../zabbix/service';

const r = Router();

const authMode = z.enum(['auto', 'bearer', 'legacy']);

const saveBody = z.object({
  url: z.string().min(1),
  token: z.string().optional(),
  auth_mode: authMode.default('auto'),
  verify_tls: z.boolean().default(true),
  sync_enabled: z.boolean().default(false),
  sync_interval_sec: z.number().int().min(60).max(86400).default(300),
});

const testBody = z.object({
  url: z.string().optional(),
  token: z.string().optional(),
  auth_mode: authMode.optional(),
  verify_tls: z.boolean().optional(),
});

function endpointOf(url: string): string {
  try {
    return normalizeEndpoint(url);
  } catch (e) {
    throw new HttpError(400, `URL inválida: ${(e as Error).message}`);
  }
}

// O token nunca é devolvido ao frontend: apenas "token_set".
r.get('/', ah(async (_req, res) => {
  const c = await loadConfig();
  if (!c) return res.json({ configured: false });
  res.json({
    configured: true,
    url: c.url,
    token_set: true,
    auth_mode: c.auth_mode,
    resolved_mode: c.resolved_mode,
    verify_tls: !!c.verify_tls,
    api_version: c.api_version,
    sync_enabled: !!c.sync_enabled,
    sync_interval_sec: c.sync_interval_sec,
    last_sync_at: c.last_sync_at,
  });
}));

r.post('/test', ah(async (req, res) => {
  const b = testBody.parse(req.body ?? {});
  const cur = await loadConfig();
  const endpoint = b.url?.trim() ? endpointOf(b.url) : cur?.url;
  if (!endpoint) throw new HttpError(400, 'Informe a URL do Zabbix');

  // Reaproveita o token salvo apenas se o endpoint for o mesmo (evita enviar o token a outro destino).
  const token = b.token?.trim() || (cur && cur.url === endpoint ? decrypt(cur.token_enc) : '');
  if (!token) throw new HttpError(400, 'Informe o token da API');

  try {
    const result = await probe({
      endpoint,
      token,
      authMode: b.auth_mode ?? cur?.auth_mode ?? 'auto',
      verifyTls: b.verify_tls ?? (cur ? !!cur.verify_tls : true),
    });
    res.json({ ok: true, endpoint, ...result });
  } catch (e) {
    res.json({ ok: false, endpoint, error: (e as Error).message });
  }
}));

r.put('/', ah(async (req, res) => {
  const b = saveBody.parse(req.body);
  const endpoint = endpointOf(b.url);
  const cur = await loadConfig();

  const newToken = b.token?.trim();
  if (!newToken && !cur) throw new HttpError(400, 'Informe o token da API');
  if (!newToken && cur && cur.url !== endpoint) {
    throw new HttpError(400, 'Ao alterar a URL, informe o token novamente.');
  }
  const token = newToken || decrypt(cur!.token_enc);

  let test: (ProbeResult & { ok: true }) | { ok: false; error: string };
  try {
    test = { ok: true, ...(await probe({ endpoint, token, authMode: b.auth_mode, verifyTls: b.verify_tls })) };
  } catch (e) {
    test = { ok: false, error: (e as Error).message };
  }
  const resolved = test.ok ? test.mode : b.auth_mode === 'legacy' ? 'legacy' : 'bearer';
  const version = test.ok ? test.version : null;

  const values = [endpoint, encrypt(token), b.auth_mode, resolved, b.verify_tls ? 1 : 0, version, b.sync_enabled ? 1 : 0, b.sync_interval_sec];
  if (cur) {
    await pool.query(
      `UPDATE zabbix_configs SET url=?, token_enc=?, auth_mode=?, resolved_mode=?, verify_tls=?, api_version=?,
         sync_enabled=?, sync_interval_sec=? WHERE id=?`,
      [...values, cur.id],
    );
  } else {
    await pool.query<ResultSetHeader>(
      `INSERT INTO zabbix_configs (url, token_enc, auth_mode, resolved_mode, verify_tls, api_version, sync_enabled, sync_interval_sec)
       VALUES (?,?,?,?,?,?,?,?)`,
      values,
    );
  }
  res.json({ saved: true, test });
}));

export default r;
