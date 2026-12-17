export type WidgetType = 'kpi' | 'timeseries' | 'table' | 'triggers' | 'gauge';
export type Source = 'zabbix' | 'mysql' | 'both';

export type ValueFormat = 'auto' | 'number' | 'uptime' | 'uptime_cs' | 'duration' | 'bytes' | 'bps' | 'percent' | 'unixtime';

export interface ItemRef {
  format?: ValueFormat;
  itemid: string;
  name?: string;
  host?: string;
  units?: string;
  key_?: string;
}

export interface WidgetConfig {
  source: Source;
  items: ItemRef[];
  range: number;
  chartStyle: 'line' | 'area';
  min: number;
  max: number;
  hostids: string[];
  minSeverity: number;
}

export interface Widget {
  id: number;
  dashboard_id: number;
  title: string;
  type: WidgetType;
  config: WidgetConfig;
  refresh_sec: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DashboardSummary {
  id: number;
  name: string;
  description?: string | null;
  widget_count?: number;
}
export interface Dashboard extends DashboardSummary {
  widgets: Widget[];
}

export interface ZabbixConfig {
  configured: boolean;
  url?: string;
  token_set?: boolean;
  auth_mode?: 'auto' | 'bearer' | 'legacy';
  resolved_mode?: 'bearer' | 'legacy';
  verify_tls?: boolean;
  api_version?: string | null;
  sync_enabled?: boolean;
  sync_interval_sec?: number;
  last_sync_at?: string | null;
}

export interface TestResult {
  ok: boolean;
  endpoint?: string;
  version?: string;
  mode?: 'bearer' | 'legacy';
  hostCount?: number;
  note?: string;
  error?: string;
}

export interface ZHost { hostid: string; host: string; name: string; status: string }
export interface ZItem {
  itemid: string; hostid: string; name: string; key_: string; units: string;
  value_type: string; lastvalue: string; lastclock: string;
  hosts?: { hostid: string; name: string }[];
}
export interface ZTrigger {
  triggerid: string; description: string; priority: string; lastchange: string;
  hosts?: { hostid: string; name: string }[];
}
export interface Series { itemid: string; name: string; host: string; units: string; points: [number, number][] }
export interface HistoryResponse { source_used: Source; warning?: string; series: Series[] }
export interface LatestItem {
  itemid: string; hostid: string; name: string; host: string; key_: string; units: string;
  value: string | null; clock: number;
}
export interface LatestResponse { source_used: Source; warning?: string; items: LatestItem[] }
export interface SyncLog {
  id: number; trigger_type: string; status: 'running' | 'success' | 'error';
  items_synced: number; history_rows: number; message: string | null; started_at: string;
}
