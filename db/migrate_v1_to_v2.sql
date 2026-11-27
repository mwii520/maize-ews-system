-- =====================================================================
-- migrate_v1_to_v2.sql
-- Adds the false-alarm control features required by the proposal,
-- Chapter 3, Section "Control of False Alarms", to the running
-- five-table prototype (schema_v1.sql).
--
--   4. Treated grain : gas alerts pause for a set period; temperature
--      and humidity alerts continue. The baseline is recorded again
--      after airing.
--   5. Confirmation  : the user marks an alert "confirmed" or
--      "false alarm", and that label is stored so the false-alarm
--      count can be reported (Evaluation, Table "Evaluation measures").
--
-- Safe to run more than once.
-- =====================================================================

USE maize_ews;

-- ---------------------------------------------------------------------
-- alerts.status - lifecycle of an alert
-- ---------------------------------------------------------------------
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = 'maize_ews'
               AND TABLE_NAME = 'alerts' AND COLUMN_NAME = 'status');
SET @sql := IF(@has = 0,
  'ALTER TABLE alerts
     ADD COLUMN status ENUM(''ACTIVE'',''CONFIRMED'',''FALSE_ALARM'')
       NOT NULL DEFAULT ''ACTIVE'' AFTER message,
     ADD COLUMN resolved_by INT NULL AFTER status,
     ADD COLUMN resolved_at TIMESTAMP NULL AFTER resolved_by,
     ADD INDEX idx_status (status)',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- Who resolved it (optional, no user table in the prototype).
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = 'maize_ews'
               AND TABLE_NAME = 'alerts' AND COLUMN_NAME = 'resolved_note');
SET @sql := IF(@has = 0,
  'ALTER TABLE alerts ADD COLUMN resolved_note VARCHAR(160) NULL AFTER resolved_at',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- Was this alert raised while the grain was being treated? Used to
-- report how many alerts happened during a pesticide pause.
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = 'maize_ews'
               AND TABLE_NAME = 'alerts' AND COLUMN_NAME = 'grain_treated');
SET @sql := IF(@has = 0,
  'ALTER TABLE alerts ADD COLUMN grain_treated TINYINT(1) NOT NULL DEFAULT 0 AFTER message',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- Devices keep the time of the last baseline recording.
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = 'maize_ews'
               AND TABLE_NAME = 'devices' AND COLUMN_NAME = 'baseline_at');
SET @sql := IF(@has = 0,
  'ALTER TABLE devices ADD COLUMN baseline_at TIMESTAMP NULL AFTER gas_ref_base',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------------------------------------------------------------------
-- Second stack channel. The node carries one MQ-135 per stack plus the
-- clean-air reference, so the gas rule runs once per stack:
--   D1 = Gs1/Gs10 - Gr/Gr0      D2 = Gs2/Gs20 - Gr/Gr0
-- ---------------------------------------------------------------------
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = 'maize_ews'
               AND TABLE_NAME = 'readings' AND COLUMN_NAME = 'gas_stack2');
SET @sql := IF(@has = 0,
  'ALTER TABLE readings
     ADD COLUMN gas_stack2 FLOAT NULL AFTER gas_stack,
     ADD COLUMN gas_d2 FLOAT NULL AFTER gas_d',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = 'maize_ews'
               AND TABLE_NAME = 'devices' AND COLUMN_NAME = 'gas_stack2_base');
SET @sql := IF(@has = 0,
  'ALTER TABLE devices ADD COLUMN gas_stack2_base FLOAT NULL AFTER gas_stack_base',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- Per-stack gas levels, so a rise on ONE stack still raises an alert
-- even when the other stack is already high.
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = 'maize_ews'
               AND TABLE_NAME = 'readings' AND COLUMN_NAME = 'gas1_level');
SET @sql := IF(@has = 0,
  'ALTER TABLE readings
     ADD COLUMN gas1_level VARCHAR(8) NULL AFTER gas_level,
     ADD COLUMN gas2_level VARCHAR(8) NULL AFTER gas1_level',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------------------------------------------------------------------
-- treatments - "grain treated" pauses
--   status: ACTIVE (gas alerts paused) or ENDED
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS treatments (
  treatment_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  device_id    INT NOT NULL,
  reason       VARCHAR(160) NULL,        -- pesticide name / label, if known
  duration_min INT NOT NULL DEFAULT 240, -- from the pesticide label
  started_by   VARCHAR(60)  NULL,
  started_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  ended_at     TIMESTAMP NULL,
  status       ENUM('ACTIVE','ENDED') NOT NULL DEFAULT 'ACTIVE',
  FOREIGN KEY (device_id) REFERENCES devices(device_id) ON DELETE CASCADE,
  KEY idx_device_status (device_id, status)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Alert resolution
-- ---------------------------------------------------------------------
-- Usage: POST /api/alerts/resolve  {alert_id, status, note}
--        status = CONFIRMED | FALSE_ALARM

-- ---------------------------------------------------------------------
-- Seed the "no treatment active" state is implicit: no rows.
-- ---------------------------------------------------------------------
SELECT 'migrate_v1_to_v2 complete' AS result;
