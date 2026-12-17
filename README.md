# Zabbix Dashboard

Dashboards manuais (React) sobre a API do Zabbix, com persistência em MySQL.

```
Monitoramento/
├── docker-compose.yml
├── .env.example
├── backend/                  Node + Express + TypeScript + mysql2
│   ├── sql/schema.sql        schema inicial (idempotente; o backend também aplica no start)
│   └── src/
│       ├── index.ts          bootstrap, rotas, scheduler
│       ├── config.ts  db.ts
│       ├── lib/              crypto (AES-GCM), http (erros), series (downsample)
│       ├── zabbix/           client (JSON-RPC, Bearer/legacy, normalização de URL), queries, service
│       ├── services/sync.ts  coleta Zabbix -> MySQL, retenção, scheduler
│       └── routes/           config, zabbix, metrics, dashboards(+widgets), sync
└── frontend/                 Vite + React + TS + Tailwind + Recharts + react-grid-layout
    └── src/{App.tsx, api.ts, hooks.ts, components/}
```

## 1. Credenciais e `.env`

```bash
cp .env.example .env
openssl rand -hex 32        # cole em APP_SECRET
```

- **MySQL em container (padrão):** defina `DB_PASSWORD` e `DB_ROOT_PASSWORD`; mantenha `DB_HOST=mysql` e `COMPOSE_PROFILES=localdb`.
- **MySQL próprio/externo:** preencha `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` e remova `COMPOSE_PROFILES`.
  Crie antes o banco e um usuário com `ALL` nele:
  ```sql
  CREATE DATABASE zabbix_dashboard CHARACTER SET utf8mb4;
  CREATE USER 'zbxdash'@'%' IDENTIFIED BY '...';
  GRANT ALL ON zabbix_dashboard.* TO 'zbxdash'@'%';
  ```
  As tabelas são criadas pelo backend no start (ou manualmente: `mysql -u zbxdash -p zabbix_dashboard < backend/sql/schema.sql`).
  Dentro do Docker, para um MySQL no próprio host use `DB_HOST=host.docker.internal`.

## 2. Subir

**Docker:**
```bash
docker compose up -d --build
# abra http://localhost:8080
```

**Sem Docker (dev):** precisa de Node 20+ e um MySQL acessível.
```bash
cd backend  && npm install && npm run dev      # API em :3001 (lê ../.env)
cd frontend && npm install && npm run dev      # UI em :5173 (proxy /api -> :3001)
```
Use `DB_HOST=localhost` no `.env` neste modo.

## 3. Conectar ao Zabbix

1. Zabbix: *Users → API tokens → Create API token* (usuário com leitura nos hosts desejados; prefira um usuário dedicado **somente leitura**).
2. App: **⚙ Configuração** → URL (`192.168.1.10`, `http://ip/zabbix` ou `http://ip:8080/api_jsonrpc.php` — o sufixo é normalizado) e token → **Testar conexão** (mostra versão da API, modo de autenticação e nº de hosts) → **Salvar configuração**.

Autenticação por versão (modo *Automática* detecta via `apiinfo.version`, e tenta o outro modo se o primeiro falhar):

| Zabbix | Como o token vai |
|---|---|
| ≥ 6.4 | `Authorization: Bearer <token>` |
| 5.4 – 6.2 | campo `"auth"` no payload JSON-RPC (removido a partir do 7.2) |

## 4. Primeiro dashboard

1. **+ Novo** → nome → entra em modo edição.
2. **+ Widget**: título, tipo (KPI, série temporal, tabela, triggers, gauge), origem (Zabbix / MySQL / Ambos), host → item, intervalo e refresh.
3. Arraste pelo título e redimensione pelo canto; o layout (x, y, w, h) é salvo no MySQL ao soltar.
4. **Concluir** trava o layout.

**Origem dos dados:** *Zabbix* = tempo real; *MySQL* = só dados já sincronizados; *Ambos* = Zabbix ao vivo com fallback para MySQL se a API cair.
Widgets com origem MySQL/Ambos entram automaticamente na coleta (ao salvar o widget, no **Sincronizar agora** ou no intervalo configurado). Primeira coleta traz 24 h de histórico; depois é incremental. Retenção: `RETENTION_DAYS`.

## Tabelas

`zabbix_configs` (token criptografado) · `dashboards` · `dashboard_widgets` (config JSON + x/y/w/h) · `zabbix_items` · `zabbix_history` · `metric_snapshots` · `sync_logs`

## Segurança / produção

- **A aplicação não tem login próprio.** Quem acessa a UI enxerga os dados e pode trocar a configuração. Por isso as portas do compose estão em `127.0.0.1`. Para expor na rede, coloque atrás de um reverse proxy com autenticação (basic auth/SSO) e TLS.
- O token é criptografado (AES-256-GCM, chave = `APP_SECRET`) e **nunca** volta para o navegador. Perder/trocar o `APP_SECRET` exige salvar o token de novo.
- O backend faz requisições à URL informada na configuração (SSRF por design): mantenha o acesso à UI restrito.
- "Validar certificado TLS" desligado expõe o token a MITM — só para certificado autoassinado em rede confiável.
- Histórico: apenas itens numéricos (float/unsigned). Itens texto/log aparecem só em KPI/tabela.
