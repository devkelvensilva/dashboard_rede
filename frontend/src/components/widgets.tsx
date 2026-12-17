import { useMemo } from 'react';
import {
  Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { api } from '../api';
import { usePolling } from '../hooks';
import { fmtTime, formatValue } from '../lib/format';
import type { ValueFormat, Widget } from '../types';

const fmtOf = (w: Widget, itemid: string): ValueFormat => w.config.items.find((i) => i.itemid === itemid)?.format ?? 'auto';

const COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#f472b6', '#a78bfa', '#fb923c'];
const SEVERITY = [
  ['Não classificado', 'bg-slate-600'], ['Informação', 'bg-sky-700'], ['Atenção', 'bg-yellow-600'],
  ['Média', 'bg-orange-600'], ['Alta', 'bg-red-600'], ['Desastre', 'bg-red-800'],
] as const;

const Status = ({ error, loading, warning }: { error: string | null; loading: boolean; warning?: string }) => (
  <>
    {error && <div className="mb-1 rounded bg-red-900/40 px-2 py-1 text-xs text-red-300">{error}</div>}
    {!error && warning && <div className="mb-1 rounded bg-yellow-900/40 px-2 py-1 text-xs text-yellow-300">{warning}</div>}
    {loading && <div className="text-xs text-slate-500">carregando…</div>}
  </>
);

/** Ponto da série mais próximo do instante t (busca binária). */
function nearest(points: [number, number][], t: number): [number, number] | null {
  if (!points.length) return null;
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid][0] < t) lo = mid + 1;
    else hi = mid;
  }
  const prev = points[Math.max(0, lo - 1)];
  const cur = points[lo];
  return Math.abs(prev[0] - t) <= Math.abs(cur[0] - t) ? prev : cur;
}

function useLatest(w: Widget) {
  const ids = w.config.items.map((i) => i.itemid);
  return usePolling(() => api.latest(ids, w.config.source), [ids.join(), w.config.source], w.refresh_sec);
}

function Kpi({ w }: { w: Widget }) {
  const { data, error, loading } = useLatest(w);
  const it = data?.items[0];
  return (
    <div className="flex h-full flex-col justify-center">
      <Status error={error} loading={loading && !data} warning={data?.warning} />
      {it && (
        <>
          <div className="truncate text-4xl font-semibold text-sky-300">{formatValue(it.value, it.units, fmtOf(w, it.itemid))}</div>
          <div className="mt-1 truncate text-xs text-slate-400">{it.host} · {it.name}</div>
          <div className="text-[11px] text-slate-500">{fmtTime(it.clock)}</div>
        </>
      )}
    </div>
  );
}

function Gauge({ w }: { w: Widget }) {
  const { data, error, loading } = useLatest(w);
  const it = data?.items[0];
  const { min, max } = w.config;
  const v = it?.value != null ? Number(it.value) : NaN;
  const pct = Number.isNaN(v) || max === min ? 0 : Math.min(1, Math.max(0, (v - min) / (max - min)));
  const color = pct < 0.7 ? '#34d399' : pct < 0.9 ? '#fbbf24' : '#f87171';
  const R = 80;
  const len = Math.PI * R;
  return (
    <div className="flex h-full flex-col items-center justify-center">
      <Status error={error} loading={loading && !data} warning={data?.warning} />
      <svg viewBox="0 0 200 115" className="w-full max-w-[260px]">
        <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="#1e293b" strokeWidth="16" strokeLinecap="round" />
        <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke={color} strokeWidth="16" strokeLinecap="round"
          strokeDasharray={`${pct * len} ${len}`} />
        <text x="100" y="92" textAnchor="middle" className="fill-slate-100" fontSize="24" fontWeight="600">
          {it ? formatValue(it.value, it.units, fmtOf(w, it.itemid)) : '—'}
        </text>
        <text x="20" y="114" textAnchor="middle" className="fill-slate-500" fontSize="9">{min}</text>
        <text x="180" y="114" textAnchor="middle" className="fill-slate-500" fontSize="9">{max}</text>
      </svg>
      {it && <div className="truncate text-xs text-slate-400">{it.host} · {it.name}</div>}
    </div>
  );
}

function TimeSeries({ w, rangeOverride }: { w: Widget; rangeOverride?: number }) {
  const ids = w.config.items.map((i) => i.itemid);
  const { source, chartStyle } = w.config;
  const range = rangeOverride ?? w.config.range;
  const { data, error, loading } = usePolling(() => api.history(ids, range, source), [ids.join(), range, source], w.refresh_sec);

  const rows = useMemo(() => {
    const m = new Map<number, Record<string, number>>();
    data?.series.forEach((s) =>
      s.points.forEach(([t, v]) => {
        const r = m.get(t) ?? { t };
        r[s.itemid] = v;
        m.set(t, r);
      }),
    );
    return [...m.values()].sort((a, b) => a.t - b.t);
  }, [data]);

  const units = data?.series[0]?.units ?? '';
  const fmtT = (t: number) =>
    new Date(t * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', ...(range > 86400 ? { day: '2-digit', month: '2-digit' } : {}) });
  const Chart = chartStyle === 'area' ? AreaChart : LineChart;

  return (
    <div className="flex h-full flex-col">
      <Status error={error} loading={loading && !data} warning={data?.warning} />
      {data && rows.length === 0 && !error && <div className="text-xs text-slate-500">Sem dados no período (histórico numérico).</div>}
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <Chart data={rows} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
            <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={fmtT} stroke="#64748b" fontSize={11} />
            <YAxis stroke="#64748b" fontSize={11} width={56} tickFormatter={(v) => formatValue(v, units, data?.series[0] ? fmtOf(w, data.series[0].itemid) : 'auto')} />
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: '#64748b', strokeDasharray: '3 3' }}
              content={({ active, label }) => {
                if (!active || label == null || !data) return null;
                const t = Number(label);
                return (
                  <div className="rounded border border-slate-600 bg-slate-950/95 px-3 py-2 text-xs shadow-xl">
                    <div className="mb-1 font-medium text-slate-300">{fmtTime(t)}</div>
                    {data.series.map((s, i) => {
                      const p = nearest(s.points, t);
                      return (
                        <div key={s.itemid} className="flex items-center justify-between gap-4 py-0.5">
                          <span className="max-w-[260px] truncate"><span style={{ color: COLORS[i % COLORS.length] }}>●</span> {s.host} · {s.name}</span>
                          <span className="font-semibold text-slate-100">{p ? formatValue(p[1], s.units, fmtOf(w, s.itemid)) : '—'}</span>
                        </div>
                      );
                    })}
                  </div>
                );
              }}
            />
            {data?.series.map((s, i) =>
              chartStyle === 'area' ? (
                <Area key={s.itemid} dataKey={s.itemid} name={s.name} type="monotone" stroke={COLORS[i % COLORS.length]}
                  fill={COLORS[i % COLORS.length]} fillOpacity={0.15} dot={false} isAnimationActive={false} connectNulls />
              ) : (
                <Line key={s.itemid} dataKey={s.itemid} name={s.name} type="monotone" stroke={COLORS[i % COLORS.length]}
                  dot={false} strokeWidth={1.8} isAnimationActive={false} connectNulls />
              ),
            )}
          </Chart>
        </ResponsiveContainer>
      </div>
      {data && data.series.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-400">
          {data.series.map((s, i) => (
            <span key={s.itemid}><span style={{ color: COLORS[i % COLORS.length] }}>●</span> {s.host} · {s.name}</span>
          ))}
        </div>
      )}
    </div>
  );
}

function ItemsTable({ w }: { w: Widget }) {
  const { data, error, loading } = useLatest(w);
  return (
    <div className="h-full overflow-auto">
      <Status error={error} loading={loading && !data} warning={data?.warning} />
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-slate-900 text-xs uppercase text-slate-400">
          <tr><th className="py-1 pr-2">Host</th><th className="pr-2">Item</th><th className="pr-2 text-right">Valor</th><th>Atualizado</th></tr>
        </thead>
        <tbody>
          {data?.items.map((i) => (
            <tr key={i.itemid} className="border-t border-slate-800">
              <td className="py-1 pr-2">{i.host}</td>
              <td className="pr-2 text-slate-300">{i.name}</td>
              <td className="pr-2 text-right font-medium text-sky-300">{formatValue(i.value, i.units, fmtOf(w, i.itemid))}</td>
              <td className="text-xs text-slate-500">{fmtTime(i.clock)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Triggers({ w }: { w: Widget }) {
  const { hostids, minSeverity } = w.config;
  const { data, error, loading } = usePolling(() => api.triggers(hostids, minSeverity), [hostids.join(), minSeverity], w.refresh_sec);
  return (
    <div className="h-full overflow-auto">
      <Status error={error} loading={loading && !data} />
      {data && data.length === 0 && <div className="py-4 text-center text-sm text-emerald-400">Nenhum problema ativo ✔</div>}
      <ul className="space-y-1">
        {data?.map((t) => {
          const [label, cls] = SEVERITY[Number(t.priority)] ?? SEVERITY[0];
          return (
            <li key={t.triggerid} className="flex items-start gap-2 rounded border border-slate-800 px-2 py-1 text-sm">
              <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold text-white ${cls}`}>{label}</span>
              <div className="min-w-0">
                <div className="truncate">{t.description}</div>
                <div className="text-xs text-slate-500">{t.hosts?.map((h) => h.name).join(', ')} · {fmtTime(t.lastchange)}</div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function WidgetBody({ w, rangeOverride }: { w: Widget; rangeOverride?: number }) {
  switch (w.type) {
    case 'kpi': return <Kpi w={w} />;
    case 'gauge': return <Gauge w={w} />;
    case 'timeseries': return <TimeSeries w={w} rangeOverride={rangeOverride} />;
    case 'table': return <ItemsTable w={w} />;
    case 'triggers': return <Triggers w={w} />;
  }
}
