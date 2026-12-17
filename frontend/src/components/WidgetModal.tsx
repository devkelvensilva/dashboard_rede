import { useEffect, useState } from 'react';
import { api, WidgetInput } from '../api';
import type { Source, Widget, WidgetConfig, WidgetType, ZHost } from '../types';
import ItemPicker from './ItemPicker';
import Modal from './Modal';

const TYPES: { v: WidgetType; l: string }[] = [
  { v: 'kpi', l: 'KPI / valor atual' },
  { v: 'timeseries', l: 'Gráfico de série temporal' },
  { v: 'table', l: 'Tabela de itens/hosts' },
  { v: 'triggers', l: 'Triggers / problemas ativos' },
  { v: 'gauge', l: 'Gauge / percentual' },
];
const RANGES = [[900, '15 min'], [3600, '1 hora'], [21600, '6 horas'], [86400, '24 horas'], [604800, '7 dias']] as const;
const REFRESH = [[5, '5 s'], [10, '10 s'], [30, '30 s'], [60, '1 min'], [300, '5 min']] as const;
const SEV = ['Todas', 'Informação+', 'Atenção+', 'Média+', 'Alta+', 'Desastre'];

const defaults: WidgetConfig = { source: 'zabbix', items: [], range: 3600, chartStyle: 'line', min: 0, max: 100, hostids: [], minSeverity: 0 };

export default function WidgetModal({ widget, onClose, onSave }: { widget?: Widget; onClose: () => void; onSave: (w: WidgetInput) => Promise<void> }) {
  const [title, setTitle] = useState(widget?.title ?? '');
  const [type, setType] = useState<WidgetType>(widget?.type ?? 'kpi');
  const [cfg, setCfg] = useState<WidgetConfig>({ ...defaults, ...widget?.config });
  const [refresh, setRefresh] = useState(widget?.refresh_sec ?? 30);
  const [hosts, setHosts] = useState<ZHost[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof WidgetConfig>(k: K, v: WidgetConfig[K]) => setCfg((c) => ({ ...c, [k]: v }));
  const single = type === 'kpi' || type === 'gauge';

  useEffect(() => {
    if (type === 'triggers') api.hosts().then(setHosts).catch(() => undefined);
  }, [type]);

  const changeType = (t: WidgetType) => {
    setType(t);
    if ((t === 'kpi' || t === 'gauge') && cfg.items.length > 1) set('items', cfg.items.slice(0, 1));
  };

  const submit = async () => {
    setErr('');
    if (!title.trim()) return setErr('Informe um título');
    if (type !== 'triggers' && cfg.items.length === 0) return setErr('Selecione ao menos um item');
    if (type === 'gauge' && cfg.max <= cfg.min) return setErr('Máximo deve ser maior que o mínimo');
    setBusy(true);
    try {
      await onSave({ title: title.trim(), type, config: cfg, refresh_sec: refresh });
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal title={widget ? 'Editar widget' : 'Novo widget'} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Título</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <label className="label">Tipo</label>
            <select className="input" value={type} onChange={(e) => changeType(e.target.value as WidgetType)}>
              {TYPES.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
            </select>
          </div>
        </div>

        {type !== 'triggers' && (
          <div>
            <label className="label">Origem dos dados</label>
            <select className="input" value={cfg.source} onChange={(e) => set('source', e.target.value as Source)}>
              <option value="zabbix">Tempo real (Zabbix API)</option>
              <option value="mysql">Dados salvos (MySQL)</option>
              <option value="both">Ambos (Zabbix, com fallback para MySQL)</option>
            </select>
            {cfg.source !== 'zabbix' && (
              <p className="mt-1 text-xs text-slate-500">Os itens deste widget passam a ser coletados na sincronização (manual ou periódica).</p>
            )}
          </div>
        )}

        {type !== 'triggers' && (
          <div>
            <label className="label">Item{single ? '' : 'ns'}</label>
            <ItemPicker value={cfg.items} onChange={(v) => set('items', v)} multiple={!single} />
          </div>
        )}

        <div className="grid grid-cols-3 gap-3">
          {type === 'timeseries' && (
            <>
              <div>
                <label className="label">Intervalo</label>
                <select className="input" value={cfg.range} onChange={(e) => set('range', Number(e.target.value))}>
                  {RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Estilo</label>
                <select className="input" value={cfg.chartStyle} onChange={(e) => set('chartStyle', e.target.value as 'line' | 'area')}>
                  <option value="line">Linha</option>
                  <option value="area">Área</option>
                </select>
              </div>
            </>
          )}
          {type === 'gauge' && (
            <>
              <div>
                <label className="label">Mínimo</label>
                <input type="number" className="input" value={cfg.min} onChange={(e) => set('min', Number(e.target.value))} />
              </div>
              <div>
                <label className="label">Máximo</label>
                <input type="number" className="input" value={cfg.max} onChange={(e) => set('max', Number(e.target.value))} />
              </div>
            </>
          )}
          {type === 'triggers' && (
            <div>
              <label className="label">Severidade mínima</label>
              <select className="input" value={cfg.minSeverity} onChange={(e) => set('minSeverity', Number(e.target.value))}>
                {SEV.map((l, i) => <option key={i} value={i}>{l}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className="label">Atualização</label>
            <select className="input" value={refresh} onChange={(e) => setRefresh(Number(e.target.value))}>
              {REFRESH.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
        </div>

        {type === 'triggers' && (
          <div>
            <label className="label">Filtrar por hosts (vazio = todos)</label>
            <select multiple size={6} className="input !p-1" value={cfg.hostids}
              onChange={(e) => set('hostids', [...e.target.selectedOptions].map((o) => o.value))}>
              {hosts.map((h) => <option key={h.hostid} value={h.hostid}>{h.name}</option>)}
            </select>
            <p className="mt-1 text-xs text-slate-500">Ctrl/Cmd + clique para selecionar vários. Triggers sempre vêm do Zabbix em tempo real.</p>
          </div>
        )}

        {err && <div className="rounded bg-red-900/40 px-3 py-2 text-sm text-red-300">{err}</div>}
        <div className="flex justify-end gap-2">
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? 'Salvando…' : 'Salvar widget'}</button>
        </div>
      </div>
    </Modal>
  );
}
