import { useEffect, useState } from 'react';
import { api } from '../api';
import { useDebounced } from '../hooks';
import { FORMAT_LABELS, suggestFormat } from '../lib/format';
import type { ItemRef, ValueFormat, ZHost, ZItem } from '../types';

export default function ItemPicker({ value, onChange, multiple }: { value: ItemRef[]; onChange: (v: ItemRef[]) => void; multiple: boolean }) {
  const [hostQ, setHostQ] = useState('');
  const [itemQ, setItemQ] = useState('');
  const [hosts, setHosts] = useState<ZHost[]>([]);
  const [hostid, setHostid] = useState('');
  const [items, setItems] = useState<ZItem[]>([]);
  const [err, setErr] = useState('');
  const dh = useDebounced(hostQ);
  const di = useDebounced(itemQ);

  useEffect(() => {
    api.hosts(dh).then((h) => { setHosts(h); setErr(''); }).catch((e) => setErr(e.message));
  }, [dh]);

  useEffect(() => {
    if (!hostid) { setItems([]); return; }
    api.items(hostid, di).then(setItems).catch((e) => setErr(e.message));
  }, [hostid, di]);

  const toRef = (i: ZItem): ItemRef => ({ itemid: i.itemid, name: i.name, host: i.hosts?.[0]?.name, units: i.units, key_: i.key_, format: suggestFormat(i.key_, i.name, i.units) });
  const isSel = (id: string) => value.some((v) => v.itemid === id);

  const toggle = (i: ZItem) => {
    if (!multiple) return onChange([toRef(i)]);
    onChange(isSel(i.itemid) ? value.filter((v) => v.itemid !== i.itemid) : [...value, toRef(i)]);
  };
  const allSelected = items.length > 0 && items.every((i) => isSel(i.itemid));
  const toggleAll = () => {
    if (allSelected) onChange(value.filter((v) => !items.some((i) => i.itemid === v.itemid)));
    else onChange([...value, ...items.filter((i) => !isSel(i.itemid)).map(toRef)].slice(0, 20));
  };

  return (
    <div className="space-y-2">
      {err && <div className="rounded bg-red-900/40 px-2 py-1 text-xs text-red-300">{err}</div>}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <input className="input mb-1" placeholder="Buscar host…" value={hostQ} onChange={(e) => setHostQ(e.target.value)} />
          <select size={6} className="input !p-1" value={hostid} onChange={(e) => setHostid(e.target.value)}>
            {hosts.map((h) => <option key={h.hostid} value={h.hostid}>{h.name}</option>)}
          </select>
        </div>
        <div>
          <input className="input mb-1" placeholder="Filtrar item / chave…" value={itemQ} onChange={(e) => setItemQ(e.target.value)} disabled={!hostid} />
          <div className="h-[9.5rem] overflow-auto rounded-md border border-slate-700 bg-slate-900 p-1">
            {!hostid && <div className="p-2 text-xs text-slate-500">Selecione um host ao lado.</div>}
            {hostid && multiple && items.length > 0 && (
              <label className="flex cursor-pointer items-center gap-2 border-b border-slate-800 px-2 py-1 text-xs text-slate-400 hover:bg-slate-800">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} /> Marcar todos os listados (máx. 20)
              </label>
            )}
            {items.map((i) => (
              <label key={i.itemid} className="flex cursor-pointer items-start gap-2 rounded px-2 py-1 text-sm hover:bg-slate-800">
                <input type={multiple ? 'checkbox' : 'radio'} name="item-pick" className="mt-1" checked={isSel(i.itemid)} onChange={() => toggle(i)} />
                <span className="min-w-0"><span className="block truncate">{i.name}</span><span className="block truncate text-[11px] text-slate-500">{i.key_}</span></span>
              </label>
            ))}
            {hostid && items.length === 0 && <div className="p-2 text-xs text-slate-500">Nenhum item encontrado.</div>}
          </div>
        </div>
      </div>
      <div className="text-xs text-slate-400">Selecionado{multiple ? 's' : ''}:</div>
      <ul className="space-y-1">
        {value.map((v) => (
          <li key={v.itemid} className="flex items-center justify-between rounded bg-slate-800 px-2 py-1 text-sm">
            <span className="min-w-0 flex-1 truncate">{v.host} · {v.name}</span>
            <select className="ml-2 w-56 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-xs" title="Formato de exibição" value={v.format ?? 'auto'}
              onChange={(e) => onChange(value.map((x) => (x.itemid === v.itemid ? { ...x, format: e.target.value as ValueFormat } : x)))}>
              {(Object.keys(FORMAT_LABELS) as ValueFormat[]).map((f) => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}
            </select>
            <button type="button" className="ml-2 text-slate-400 hover:text-red-400" onClick={() => onChange(value.filter((x) => x.itemid !== v.itemid))}>✕</button>
          </li>
        ))}
        {value.length === 0 && <li className="text-xs text-slate-500">Nenhum item. Escolha um host e marque os itens.</li>}
      </ul>
    </div>
  );
}
