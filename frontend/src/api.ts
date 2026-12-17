import type {
  Dashboard, DashboardSummary, HistoryResponse, LatestResponse, Source, SyncLog, TestResult,
  Widget, WidgetConfig, WidgetType, ZabbixConfig, ZHost, ZItem, ZTrigger,
} from './types';

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Erro HTTP ${res.status}`);
  return data as T;
}
const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const qs = (o: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();

export interface WidgetInput { title: string; type: WidgetType; config: WidgetConfig; refresh_sec: number }
export interface ConfigInput {
  url: string; token?: string; auth_mode: 'auto' | 'bearer' | 'legacy'; verify_tls: boolean;
  sync_enabled: boolean; sync_interval_sec: number;
}

export const api = {
  getConfig: () => req<ZabbixConfig>('/config'),
  testConfig: (b: Partial<ConfigInput>) => req<TestResult>('/config/test', json('POST', b)),
  saveConfig: (b: ConfigInput) =>
    req<{ saved: boolean; test: TestResult }>('/config', json('PUT', b)),

  hosts: (search?: string) => req<ZHost[]>(`/zabbix/hosts?${qs({ search })}`),
  items: (hostid?: string, search?: string) => req<ZItem[]>(`/zabbix/items?${qs({ hostid, search })}`),
  triggers: (hostids: string[], minSeverity: number) =>
    req<ZTrigger[]>(`/zabbix/triggers?${qs({ hostids: hostids.join(','), minSeverity })}`),

  history: (itemids: string[], range: number, source: Source) =>
    req<HistoryResponse>(`/metrics/history?${qs({ itemids: itemids.join(','), range, source })}`),
  latest: (itemids: string[], source: Source) =>
    req<LatestResponse>(`/metrics/latest?${qs({ itemids: itemids.join(','), source })}`),

  dashboards: () => req<DashboardSummary[]>('/dashboards'),
  dashboard: (id: number) => req<Dashboard>(`/dashboards/${id}`),
  createDashboard: (name: string) => req<Dashboard>('/dashboards', json('POST', { name })),
  renameDashboard: (id: number, name: string) => req<unknown>(`/dashboards/${id}`, json('PUT', { name })),
  deleteDashboard: (id: number) => req<void>(`/dashboards/${id}`, json('DELETE')),
  saveLayout: (id: number, items: { id: number; x: number; y: number; w: number; h: number }[]) =>
    req<unknown>(`/dashboards/${id}/layout`, json('PUT', { items })),
  addWidget: (dashId: number, w: WidgetInput) => req<Widget>(`/dashboards/${dashId}/widgets`, json('POST', w)),
  updateWidget: (id: number, w: WidgetInput) => req<Widget>(`/widgets/${id}`, json('PUT', w)),
  deleteWidget: (id: number) => req<void>(`/widgets/${id}`, json('DELETE')),

  runSync: () => req<{ status: string; message: string }>('/sync/run', json('POST')),
  syncLogs: () => req<SyncLog[]>('/sync/logs'),
};
