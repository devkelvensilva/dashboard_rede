import { useEffect, useState } from 'react';
import { api } from '../api';
import { fmtTime } from '../lib/format';
import type { SyncLog, TestResult, ZabbixConfig } from '../types';
import Modal from './Modal';

export default function ConfigModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [cfg, setCfg] = useState<ZabbixConfig | null>(null);
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [show, setShow] = useState(false);
  const [mode, setMode] = useState<'auto' | 'bearer' | 'legacy'>('auto');
  const [verifyTls, setVerifyTls] = useState(true);
  const [syncEnabled, setSyncEnabled] = useState(false);
  const [interval, setInterval_] = useState(300);
  const [test, setTest] = useState<TestResult | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [logs, setLogs] = useState<SyncLog[]>([]);
  const [busy, setBusy] = useState('');

  const loadLogs = () => api.syncLogs().then(setLogs).catch(() => undefined);
  useEffect(() => {
    api.getConfig().then((c) => {
      setCfg(c);
      if (c.configured) {
        setUrl(c.url ?? '');
        setMode(c.auth_mode ?? 'auto');
        setVerifyTls(c.verify_tls ?? true);
        setSyncEnabled(c.sync_enabled ?? false);
        setInterval_(c.sync_interval_sec ?? 300);
      }
    });
    loadLogs();
  }, []);

  const body = () => ({ url, token: token || undefined, auth_mode: mode, verify_tls: verifyTls, sync_enabled: syncEnabled, sync_interval_sec: interval });

  const run = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    setMsg(null);
    try { await fn(); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(''); }
  };

  const doTest = () => run('test', async () => setTest(await api.testConfig(body())));
  const doSave = () => run('save', async () => {
    const r = await api.saveConfig(body());
    setToken('');
    setCfg(await api.getConfig());
    setTest(r.test);
    setMsg({ ok: true, text: r.test.ok ? 'Configuração salva.' : 'Configuração salva, mas a conexão falhou — revise URL/token.' });
    onSaved();
  });
  const doSync = () => run('sync', async () => {
    const r = await api.runSync();
    setMsg({ ok: r.status !== 'error', text: `Sync: ${r.status} — ${r.message}` });
    loadLogs();
  });

  return (
    <Modal title="Configuração do Zabbix" onClose={onClose} wide>
      <div className="space-y-4">
        <div>
          <label className="label">URL / IP do Zabbix</label>
          <input className="input" placeholder="http://192.168.1.10/zabbix  ou  http://192.168.1.10:8080/api_jsonrpc.php" value={url} onChange={(e) => setUrl(e.target.value)} />
          <p className="mt-1 text-xs text-slate-500">O sufixo <code>/api_jsonrpc.php</code> é adicionado automaticamente.</p>
        </div>
        <div>
          <label className="label">Token de API</label>
          <div className="flex gap-2">
            <input className="input" type={show ? 'text' : 'password'} autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)}
              placeholder={cfg?.token_set ? '•••••••• (salvo — deixe vazio para manter)' : 'Cole o token (Users → API tokens)'} />
            <button type="button" className="btn" onClick={() => setShow((s) => !s)}>{show ? 'Ocultar' : 'Mostrar'}</button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Autenticação</label>
            <select className="input" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              <option value="auto">Automática (pela versão)</option>
              <option value="bearer">Header Bearer (Zabbix ≥ 6.4)</option>
              <option value="legacy">Campo "auth" (Zabbix ≤ 6.2)</option>
            </select>
          </div>
          <label className="mt-6 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={verifyTls} onChange={(e) => setVerifyTls(e.target.checked)} />
            Validar certificado TLS
          </label>
        </div>
        {!verifyTls && <p className="rounded bg-yellow-900/30 px-3 py-2 text-xs text-yellow-300">Sem validação TLS o token trafega sujeito a interceptação (MITM). Use apenas em rede confiável / certificado autoassinado.</p>}

        <div className="grid grid-cols-2 gap-3 rounded border border-slate-800 p-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={syncEnabled} onChange={(e) => setSyncEnabled(e.target.checked)} />
            Sincronizar para o MySQL periodicamente
          </label>
          <div>
            <label className="label">Intervalo (segundos, mín. 60)</label>
            <input type="number" min={60} className="input" value={interval} onChange={(e) => setInterval_(Number(e.target.value))} />
          </div>
          <p className="col-span-2 text-xs text-slate-500">Coleta os itens dos widgets com origem “MySQL” ou “Ambos”. Última: {cfg?.last_sync_at ? fmtTime(new Date(cfg.last_sync_at).getTime() / 1000) : 'nunca'}</p>
        </div>

        {test && (
          <div className={`rounded px-3 py-2 text-sm ${test.ok ? 'bg-emerald-900/30 text-emerald-300' : 'bg-red-900/40 text-red-300'}`}>
            {test.ok
              ? <>✔ Conectado — Zabbix API <b>{test.version}</b> · modo <b>{test.mode === 'bearer' ? 'Bearer' : 'auth (legado)'}</b> · {test.hostCount} hosts{test.note && <> · {test.note}</>}</>
              : <>✖ {test.error}</>}
            {test.endpoint && <div className="text-xs opacity-70">{test.endpoint}</div>}
          </div>
        )}
        {msg && <div className={`rounded px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-900/30 text-emerald-300' : 'bg-red-900/40 text-red-300'}`}>{msg.text}</div>}

        <div className="flex flex-wrap justify-end gap-2">
          <button className="btn" onClick={doSync} disabled={!!busy || !cfg?.configured}>{busy === 'sync' ? 'Sincronizando…' : 'Sincronizar agora'}</button>
          <button className="btn" onClick={doTest} disabled={!!busy}>{busy === 'test' ? 'Testando…' : 'Testar conexão'}</button>
          <button className="btn btn-primary" onClick={doSave} disabled={!!busy}>{busy === 'save' ? 'Salvando…' : 'Salvar configuração'}</button>
        </div>

        {logs.length > 0 && (
          <div>
            <div className="label">Últimas coletas</div>
            <ul className="max-h-36 space-y-1 overflow-auto text-xs">
              {logs.slice(0, 8).map((l) => (
                <li key={l.id} className="flex gap-2 text-slate-400">
                  <span className={l.status === 'success' ? 'text-emerald-400' : l.status === 'error' ? 'text-red-400' : 'text-yellow-400'}>{l.status}</span>
                  <span>{new Date(l.started_at).toLocaleString('pt-BR')}</span>
                  <span className="text-slate-500">[{l.trigger_type}]</span>
                  <span className="truncate">{l.message}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
