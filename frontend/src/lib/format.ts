import type { ValueFormat } from '../types';

export const FORMAT_LABELS: Record<ValueFormat, string> = {
  auto: 'Automático (unidade do Zabbix)',
  number: 'Número simples',
  uptime: 'Uptime (valor em segundos)',
  uptime_cs: 'Uptime SNMP (centésimos de segundo / timeticks)',
  duration: 'Duração (segundos → ms / s / min / h)',
  bytes: 'Bytes (KB/MB/GB, base 1024)',
  bps: 'Bits por segundo (Kbps/Mbps/Gbps)',
  percent: 'Percentual (%)',
  unixtime: 'Data/hora (unix timestamp)',
};

/** Sugere o formato pelo nome/chave/unidade do item (o usuário pode trocar). */
export function suggestFormat(key = '', name = '', units = ''): ValueFormat {
  const k = `${key} ${name}`.toLowerCase();
  if (/sysuptime|1\.3\.6\.1\.2\.1\.1\.3\.0|timeticks/.test(k)) return 'uptime_cs';
  if (/uptime/.test(k) || units === 'uptime') return 'uptime';
  if (units === 'unixtime') return 'unixtime';
  if (units === 'bps') return 'bps';
  if (units === 'B' || units === 'Bps') return 'bytes';
  if (units === '%') return 'percent';
  return 'auto';
}

function scaled(n: number, base: number, prefixes: string[]) {
  let i = 0;
  let x = n;
  while (Math.abs(x) >= base && i < prefixes.length - 1) {
    x /= base;
    i++;
  }
  return { x, p: prefixes[i] };
}
const trim = (n: number, d = 2) => Number(n.toFixed(d)).toString();

function uptime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

function duration(sec: number): string {
  const a = Math.abs(sec);
  if (a === 0) return '0 s';
  if (a < 1) return `${trim(sec * 1000)} ms`;
  if (a < 60) return `${trim(sec)} s`;
  if (a < 3600) return `${trim(sec / 60)} min`;
  if (a < 86400) return `${trim(sec / 3600)} h`;
  return `${trim(sec / 86400)} d`;
}

/** Formata valores do Zabbix. `format` (escolhido no widget) tem prioridade sobre a unidade. */
export function formatValue(raw: string | number | null | undefined, units = '', format: ValueFormat = 'auto'): string {
  if (raw === null || raw === undefined || raw === '') return '—';
  const n = Number(raw);
  if (Number.isNaN(n)) return String(raw);

  switch (format) {
    case 'number': return trim(n);
    case 'uptime': return uptime(n);
    case 'uptime_cs': return uptime(n / 100);
    case 'duration': return duration(n);
    case 'bytes': { const s = scaled(n, 1024, ['', 'K', 'M', 'G', 'T']); return `${trim(s.x)} ${s.p}B`; }
    case 'bps': { const s = scaled(n, 1000, ['', 'K', 'M', 'G', 'T']); return `${trim(s.x)} ${s.p}bps`; }
    case 'percent': return `${trim(n, 1)}%`;
    case 'unixtime': return new Date(n * 1000).toLocaleString('pt-BR');
  }

  const u = units.trim();
  if (u === 'bps' || u === 'b') return formatValue(n, u, 'bps').replace('bps', u === 'b' ? 'b' : 'bps');
  if (u === 'B' || u === 'Bps') {
    const s = scaled(n, 1024, ['', 'K', 'M', 'G', 'T']);
    return `${trim(s.x)} ${s.p}${u}`;
  }
  if (u === 'uptime') return uptime(n);
  if (u === 'unixtime') return formatValue(n, u, 'unixtime');
  if (u === 's') return duration(n);
  if (u === '%') return `${trim(n, 1)}%`;
  return `${trim(n)}${u ? ` ${u}` : ''}`;
}

export const fmtTime = (clock: number | string) => (Number(clock) ? new Date(Number(clock) * 1000).toLocaleString('pt-BR') : '—');
