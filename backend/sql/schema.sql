-- Schema inicial (idempotente). Executado automaticamente pelo backend no start,
-- mas pode ser aplicado manualmente: mysql -u USER -p DB_NAME < backend/sql/schema.sql

CREATE TABLE IF NOT EXISTS zabbix_configs (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name              VARCHAR(100) NOT NULL DEFAULT 'default',
  url               VARCHAR(500) NOT NULL,                 -- endpoint normalizado (.../api_jsonrpc.php)
  token_enc         TEXT NOT NULL,                         -- token criptografado (AES-256-GCM)
  auth_mode         ENUM('auto','bearer','legacy') NOT NULL DEFAULT 'auto',
  resolved_mode     ENUM('bearer','legacy') NOT NULL DEFAULT 'bearer',
  verify_tls        TINYINT(1) NOT NULL DEFAULT 1,
  api_version       VARCHAR(30) NULL,
  is_active         TINYINT(1) NOT NULL DEFAULT 1,
  sync_enabled      TINYINT(1) NOT NULL DEFAULT 0,
  sync_interval_sec INT UNSIGNED NOT NULL DEFAULT 300,
  last_sync_at      DATETIME NULL,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS dashboards (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS dashboard_widgets (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  dashboard_id  INT UNSIGNED NOT NULL,
  title         VARCHAR(120) NOT NULL,
  type          ENUM('kpi','timeseries','table','triggers','gauge') NOT NULL,
  config        JSON NOT NULL,                              -- origem, itens, intervalo, min/max, filtros
  refresh_sec   INT UNSIGNED NOT NULL DEFAULT 30,
  x             INT NOT NULL DEFAULT 0,
  y             INT NOT NULL DEFAULT 0,
  w             INT NOT NULL DEFAULT 4,
  h             INT NOT NULL DEFAULT 3,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_widgets_dashboard (dashboard_id),
  CONSTRAINT fk_widgets_dashboard FOREIGN KEY (dashboard_id) REFERENCES dashboards(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Metadados dos itens sincronizados (permite exibir nome/host sem consultar o Zabbix)
CREATE TABLE IF NOT EXISTS zabbix_items (
  itemid      BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  hostid      BIGINT UNSIGNED NOT NULL,
  host_name   VARCHAR(255) NOT NULL,
  name        VARCHAR(500) NOT NULL,
  key_        VARCHAR(1024) NOT NULL,
  units       VARCHAR(64) NOT NULL DEFAULT '',
  value_type  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_items_host (hostid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Histórico numérico (float/unsigned) copiado do Zabbix
CREATE TABLE IF NOT EXISTS zabbix_history (
  itemid  BIGINT UNSIGNED NOT NULL,
  clock   INT UNSIGNED NOT NULL,
  value   DOUBLE NOT NULL,
  PRIMARY KEY (itemid, clock),
  KEY idx_history_clock (clock)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Snapshots do "último valor" a cada sincronização
CREATE TABLE IF NOT EXISTS metric_snapshots (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  itemid      BIGINT UNSIGNED NOT NULL,
  hostid      BIGINT UNSIGNED NOT NULL,
  lastvalue   VARCHAR(255) NULL,
  lastclock   INT UNSIGNED NOT NULL DEFAULT 0,
  captured_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_snap_item (itemid, id),
  KEY idx_snap_captured (captured_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sync_logs (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  trigger_type  VARCHAR(20) NOT NULL,                      -- manual | scheduled | widget
  status        ENUM('running','success','error') NOT NULL DEFAULT 'running',
  items_synced  INT UNSIGNED NOT NULL DEFAULT 0,
  history_rows  INT UNSIGNED NOT NULL DEFAULT 0,
  message       TEXT NULL,
  started_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at   DATETIME NULL,
  KEY idx_sync_started (started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
