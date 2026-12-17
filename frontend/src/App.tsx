import { useCallback, useEffect, useMemo, useState } from 'react';
import GridLayout, { WidthProvider } from 'react-grid-layout';
import type { Layout } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import { api, WidgetInput } from './api';
import ConfigModal from './components/ConfigModal';
import WidgetBody from './components/widgets';
import WidgetModal from './components/WidgetModal';
import type { Dashboard, DashboardSummary, Widget, ZabbixConfig } from './types';

const Grid = WidthProvider(GridLayout);
const LAST_KEY = 'zbxdash:last';
const RANGE_KEY = 'zbxdash:range';
const RANGES: [number, string][] = [[0, 'Padrão do widget'], [900, 'Últimos 15 min'], [3600, 'Última 1 hora'], [21600, 'Últimas 6 horas'], [86400, 'Últimas 24 horas'], [604800, 'Últimos 7 dias'], [2592000, 'Últimos 30 dias']];

export default function App() {
  const [list, setList] = useState<DashboardSummary[]>([]);
  const [current, setCurrent] = useState<number | null>(null);
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [editing, setEditing] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [widgetModal, setWidgetModal] = useState<{ widget?: Widget } | null>(null);
  const [cfg, setCfg] = useState<ZabbixConfig | null>(null);
  const [error, setError] = useState('');
  const [range, setRange] = useState<number>(() => Number(localStorage.getItem(RANGE_KEY)) || 0);
  const changeRange = (v: number) => { setRange(v); localStorage.setItem(RANGE_KEY, String(v)); };

  const fail = (e: unknown) => setError((e as Error).message);

  const loadList = useCallback(async (select?: number) => {
    const l = await api.dashboards();
    setList(l);
    const saved = Number(localStorage.getItem(LAST_KEY));
    const target = select ?? (l.some((d) => d.id === current) ? current : l.some((d) => d.id === saved) ? saved : l[0]?.id ?? null);
    setCurrent(target);
    if (!target) setDash(null);
  }, [current]);

  const loadConfig = () => api.getConfig().then((c) => { setCfg(c); return c; });

  useEffect(() => {
    (async () => {
      try {
        const c = await loadConfig();
        if (!c.configured) setShowConfig(true);
        await loadList();
      } catch (e) { fail(e); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (current == null) return;
    localStorage.setItem(LAST_KEY, String(current));
    api.dashboard(current).then(setDash).catch(fail);
  }, [current]);

  const layout: Layout[] = useMemo(
    () => (dash?.widgets ?? []).map((w) => ({ i: String(w.id), x: w.x, y: w.y, w: w.w, h: w.h, minW: 2, minH: 2 })),
    [dash],
  );

  const persistLayout = (l: Layout[]) => {
    if (!dash) return;
    const items = l.map((i) => ({ id: Number(i.i), x: i.x, y: i.y, w: i.w, h: i.h }));
    setDash({
      ...dash,
      widgets: dash.widgets.map((w) => { const it = items.find((i) => i.id === w.id); return it ? { ...w, ...it } : w; }),
    });
    api.saveLayout(dash.id, items).catch(fail);
  };

  const newDashboard = async () => {
    const name = window.prompt('Nome do novo dashboard:')?.trim();
    if (!name) return;
    try {
      const d = await api.createDashboard(name);
      await loadList(d.id);
      setEditing(true);
    } catch (e) { fail(e); }
  };
  const renameDashboard = async () => {
    if (!dash) return;
    const name = window.prompt('Novo nome:', dash.name)?.trim();
    if (!name) return;
    try { await api.renameDashboard(dash.id, name); await loadList(dash.id); setDash({ ...dash, name }); } catch (e) { fail(e); }
  };
  const deleteDashboard = async () => {
    if (!dash || !window.confirm(`Excluir o dashboard "${dash.name}" e todos os seus widgets?`)) return;
    try { await api.deleteDashboard(dash.id); setEditing(false); setCurrent(null); await loadList(); } catch (e) { fail(e); }
  };

  const saveWidget = async (input: WidgetInput) => {
    if (!dash) return;
    if (widgetModal?.widget) {
      const w = await api.updateWidget(widgetModal.widget.id, input);
      setDash({ ...dash, widgets: dash.widgets.map((x) => (x.id === w.id ? w : x)) });
    } else {
      const w = await api.addWidget(dash.id, input);
      setDash({ ...dash, widgets: [...dash.widgets, w] });
    }
    setWidgetModal(null);
  };
  const removeWidget = async (w: Widget) => {
    if (!dash || !window.confirm(`Remover o widget "${w.title}"?`)) return;
    try { await api.deleteWidget(w.id); setDash({ ...dash, widgets: dash.widgets.filter((x) => x.id !== w.id) }); } catch (e) { fail(e); }
  };

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 flex flex-wrap items-center gap-2 border-b border-slate-800 bg-slate-950/95 px-4 py-2 backdrop-blur">
        <h1 className="mr-2 text-lg font-semibold text-sky-400">Zabbix Dashboard</h1>
        <select className="input !w-56" value={current ?? ''} onChange={(e) => { setEditing(false); setCurrent(Number(e.target.value)); }} disabled={!list.length}>
          {!list.length && <option>Nenhum dashboard</option>}
          {list.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <button className="btn" onClick={newDashboard}>+ Novo</button>
        {dash && <button className="btn" onClick={renameDashboard}>Renomear</button>}
        {dash && <button className="btn" onClick={deleteDashboard}>Excluir</button>}
        <div className="ml-auto flex items-center gap-2">
          {cfg?.configured && <span className="text-xs text-slate-500">Zabbix {cfg.api_version ?? '?'} · {cfg.resolved_mode === 'bearer' ? 'Bearer' : 'auth'}</span>}
          {editing && <button className="btn" onClick={() => setWidgetModal({})}>+ Widget</button>}
          {dash && (
            <button className={`btn ${editing ? 'btn-primary' : ''}`} onClick={() => setEditing((e) => !e)}>
              {editing ? 'Concluir' : 'Editar dashboard'}
            </button>
          )}
          <select className="input !w-44" title="Intervalo de tempo dos gráficos" value={range} onChange={(e) => changeRange(Number(e.target.value))}>
            {RANGES.map(([v, l]) => <option key={v} value={v}>{v ? '⏱ ' : '⏱ '}{l}</option>)}
          </select>
          <button className="btn" onClick={() => setShowConfig(true)}>⚙ Configuração</button>
        </div>
      </header>

      {error && (
        <div className="mx-4 mt-3 flex justify-between rounded bg-red-900/40 px-3 py-2 text-sm text-red-300">
          <span>{error}</span><button onClick={() => setError('')}>✕</button>
        </div>
      )}

      <main className="p-3">
        {!list.length && (
          <div className="mt-24 text-center text-slate-400">
            <p className="mb-3">Nenhum dashboard criado ainda.</p>
            <button className="btn btn-primary" onClick={newDashboard}>Criar primeiro dashboard</button>
          </div>
        )}
        {dash && dash.widgets.length === 0 && (
          <div className="mt-24 text-center text-slate-400">
            <p className="mb-3">Dashboard vazio. {editing ? 'Adicione o primeiro widget.' : 'Clique em "Editar dashboard" para adicionar widgets.'}</p>
            {editing && <button className="btn btn-primary" onClick={() => setWidgetModal({})}>+ Widget</button>}
          </div>
        )}
        {dash && dash.widgets.length > 0 && (
          <Grid
            key={dash.id}
            layout={layout}
            cols={12}
            rowHeight={80}
            margin={[12, 12]}
            isDraggable={editing}
            isResizable={editing}
            draggableHandle=".drag-handle"
            onDragStop={persistLayout}
            onResizeStop={persistLayout}
          >
            {dash.widgets.map((w) => (
              <div key={w.id} className={`flex flex-col rounded-lg border bg-slate-900 ${editing ? 'border-sky-700/60' : 'border-slate-800'}`}>
                <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5">
                  <div className={`drag-handle min-w-0 flex-1 truncate text-sm font-medium ${editing ? 'cursor-move' : ''}`}>{editing && '⠿ '}{w.title}</div>
                  {editing && (
                    <div className="ml-2 flex shrink-0 gap-1 text-xs">
                      <button className="rounded px-1.5 py-0.5 hover:bg-slate-700" onClick={() => setWidgetModal({ widget: w })}>Editar</button>
                      <button className="rounded px-1.5 py-0.5 text-red-400 hover:bg-slate-700" onClick={() => removeWidget(w)}>Remover</button>
                    </div>
                  )}
                </div>
                <div className="min-h-0 flex-1 p-3"><WidgetBody w={w} rangeOverride={range || undefined} /></div>
              </div>
            ))}
          </Grid>
        )}
      </main>

      {showConfig && <ConfigModal onClose={() => setShowConfig(false)} onSaved={() => { loadConfig(); }} />}
      {widgetModal && <WidgetModal widget={widgetModal.widget} onClose={() => setWidgetModal(null)} onSave={saveWidget} />}
    </div>
  );
}
