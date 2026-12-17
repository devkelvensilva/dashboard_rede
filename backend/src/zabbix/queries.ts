import type { ZabbixClient } from './client';

export interface ZItem {
  itemid: string;
  hostid: string;
  name: string;
  key_: string;
  units: string;
  value_type: string;
  lastvalue: string;
  lastclock: string;
  hosts?: { hostid: string; name: string }[];
}

export interface ZHost {
  hostid: string;
  host: string;
  name: string;
  status: string;
}

export interface ZTrigger {
  triggerid: string;
  description: string;
  priority: string;
  lastchange: string;
  value: string;
  hosts?: { hostid: string; name: string }[];
}

const ITEM_FIELDS = ['itemid', 'hostid', 'name', 'key_', 'units', 'value_type', 'lastvalue', 'lastclock'];

export const isNumericType = (vt: string | number) => Number(vt) === 0 || Number(vt) === 3;

export function listHosts(c: ZabbixClient, search?: string) {
  return c.call<ZHost[]>('host.get', {
    output: ['hostid', 'host', 'name', 'status'],
    ...(search ? { search: { name: search, host: search }, searchByAny: true } : {}),
    sortfield: 'name',
    limit: 200,
  });
}

export function listItems(c: ZabbixClient, opts: { hostid?: string; search?: string; numericOnly?: boolean }) {
  return c.call<ZItem[]>('item.get', {
    output: ITEM_FIELDS,
    selectHosts: ['hostid', 'name'],
    ...(opts.hostid ? { hostids: opts.hostid } : {}),
    ...(opts.search ? { search: { name: opts.search, key_: opts.search }, searchByAny: true } : {}),
    ...(opts.numericOnly ? { filter: { status: 0, value_type: [0, 3] } } : { filter: { status: 0 } }),
    webitems: true,
    sortfield: 'name',
    limit: 300,
  });
}

export function getItems(c: ZabbixClient, itemids: string[]) {
  return c.call<ZItem[]>('item.get', {
    output: ITEM_FIELDS,
    selectHosts: ['hostid', 'name'],
    itemids,
    webitems: true,
  });
}

export function listTriggers(c: ZabbixClient, opts: { hostids?: string[]; minSeverity?: number; limit?: number }) {
  return c.call<ZTrigger[]>('trigger.get', {
    output: ['triggerid', 'description', 'priority', 'lastchange', 'value'],
    selectHosts: ['hostid', 'name'],
    ...(opts.hostids?.length ? { hostids: opts.hostids } : {}),
    min_severity: opts.minSeverity ?? 0,
    filter: { value: 1 },
    only_true: true,
    monitored: true,
    skipDependent: true,
    expandDescription: true,
    sortfield: ['priority', 'lastchange'],
    sortorder: 'DESC',
    limit: opts.limit ?? 100,
  });
}

/**
 * history.get agrupado por value_type (0=float, 3=unsigned). Tipos texto/log são ignorados.
 * order 'DESC' mantém os pontos mais recentes quando o limite trunca (uso na UI);
 * 'ASC' é usado na sincronização para avançar de forma contínua.
 */
export async function fetchHistory(
  c: ZabbixClient,
  items: Pick<ZItem, 'itemid' | 'value_type'>[],
  from: number | Map<string, number>,
  to: number,
  order: 'ASC' | 'DESC' = 'DESC',
  limit = 50000,
): Promise<Map<string, [number, number][]>> {
  const groups = new Map<number, string[]>();
  for (const it of items) {
    if (!isNumericType(it.value_type)) continue;
    const vt = Number(it.value_type);
    groups.set(vt, [...(groups.get(vt) ?? []), it.itemid]);
  }
  const out = new Map<string, [number, number][]>();
  for (const [vt, ids] of groups) {
    const timeFrom = typeof from === 'number' ? from : Math.min(...ids.map((id) => from.get(id) ?? 0));
    const rows = await c.call<{ itemid: string; clock: string; value: string }[]>('history.get', {
      output: ['itemid', 'clock', 'value'],
      history: vt,
      itemids: ids,
      time_from: timeFrom,
      time_till: to,
      sortfield: 'clock',
      sortorder: order,
      limit,
    });
    for (const r of rows) {
      const arr = out.get(r.itemid) ?? [];
      arr.push([Number(r.clock), Number(r.value)]);
      out.set(r.itemid, arr);
    }
  }
  if (order === 'DESC') for (const arr of out.values()) arr.reverse();
  return out;
}
