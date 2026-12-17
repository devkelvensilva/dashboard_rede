import { Agent, fetch as ufetch } from 'undici';

export type AuthMode = 'auto' | 'bearer' | 'legacy';
export type ResolvedMode = 'bearer' | 'legacy';

export class ZabbixError extends Error {
  /** code undefined = falha de rede/timeout; número = erro JSON-RPC ou status HTTP */
  constructor(message: string, public code?: number) {
    super(message);
  }
}

/**
 * Aceita "192.168.1.10", "http://ip/zabbix", "https://zbx.exemplo.com:8443/",
 * "http://ip:8080/api_jsonrpc.php", ".../index.php" e devolve sempre ".../api_jsonrpc.php".
 */
export function normalizeEndpoint(input: string): string {
  let s = input.trim();
  if (!s) throw new Error('URL do Zabbix vazia');
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  const u = new URL(s);
  let p = u.pathname.replace(/\/+$/, '');
  if (/\/api_jsonrpc\.php$/i.test(p)) return `${u.origin}${p}`;
  p = p.replace(/\/[^/]+\.php$/i, ''); // index.php, zabbix.php...
  return `${u.origin}${p}/api_jsonrpc.php`;
}

/** Bearer no header: Zabbix >= 6.4. `auth` no payload: <= 6.2 (removido no 7.2). */
export function modeForVersion(version: string): ResolvedMode {
  const m = /^(\d+)\.(\d+)/.exec(version);
  if (!m) return 'bearer';
  const major = Number(m[1]);
  const minor = Number(m[2]);
  return major > 6 || (major === 6 && minor >= 4) ? 'bearer' : 'legacy';
}

const agents = new Map<boolean, Agent>();
const agentFor = (verifyTls: boolean) => {
  let a = agents.get(verifyTls);
  if (!a) {
    a = new Agent({ connect: { rejectUnauthorized: verifyTls } });
    agents.set(verifyTls, a);
  }
  return a;
};

export interface ClientOptions {
  endpoint: string;
  token: string;
  mode: ResolvedMode;
  verifyTls: boolean;
  timeoutMs?: number;
}

export class ZabbixClient {
  private id = 0;
  constructor(private o: ClientOptions) {}

  async call<T = unknown>(method: string, params: unknown = {}, auth = true): Promise<T> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json-rpc' };
    const body: Record<string, unknown> = { jsonrpc: '2.0', method, params, id: ++this.id };
    if (auth) {
      if (this.o.mode === 'bearer') headers.Authorization = `Bearer ${this.o.token}`;
      else body.auth = this.o.token;
    }

    let res;
    try {
      res = await ufetch(this.o.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        dispatcher: agentFor(this.o.verifyTls),
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 20000),
        redirect: 'error',
      });
    } catch (e) {
      const err = e as Error & { cause?: { code?: string; message?: string } };
      const why = err.cause?.code ?? err.cause?.message ?? err.message;
      throw new ZabbixError(`falha ao conectar em ${this.o.endpoint} (${why})`);
    }

    if (!res.ok) throw new ZabbixError(`HTTP ${res.status} em ${this.o.endpoint}`, res.status);
    let json: { result?: T; error?: { code: number; message: string; data?: string } };
    try {
      json = (await res.json()) as typeof json;
    } catch {
      throw new ZabbixError('resposta não é JSON — a URL aponta para a API do Zabbix?', -1);
    }
    if (json.error) {
      throw new ZabbixError(`${json.error.message}${json.error.data ? ` — ${json.error.data}` : ''}`, json.error.code);
    }
    return json.result as T;
  }
}

export interface ProbeResult {
  version: string;
  mode: ResolvedMode;
  hostCount: number;
  note?: string;
}

/** Descobre a versão (sem auth), escolhe o modo de autenticação e valida o token. */
export async function probe(o: {
  endpoint: string;
  token: string;
  authMode: AuthMode;
  verifyTls: boolean;
}): Promise<ProbeResult> {
  const base = { endpoint: o.endpoint, token: o.token, verifyTls: o.verifyTls };
  const version = await new ZabbixClient({ ...base, mode: 'bearer' }).call<string>('apiinfo.version', {}, false);

  const preferred: ResolvedMode = o.authMode === 'auto' ? modeForVersion(version) : o.authMode;
  const other: ResolvedMode = preferred === 'bearer' ? 'legacy' : 'bearer';
  const candidates: ResolvedMode[] = o.authMode === 'auto' ? [preferred, other] : [preferred];

  let lastErr: unknown;
  for (const mode of candidates) {
    try {
      const n = await new ZabbixClient({ ...base, mode }).call<string>('host.get', { countOutput: true });
      return {
        version,
        mode,
        hostCount: Number(n),
        note: mode !== preferred ? `Modo ${preferred} falhou; usando ${mode}.` : undefined,
      };
    } catch (e) {
      lastErr = e;
      if (!(e instanceof ZabbixError) || e.code === undefined) throw e; // rede: não adianta tentar outro modo
    }
  }
  throw lastErr;
}
