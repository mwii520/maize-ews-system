-- =====================================================================
-- migrate_v2_to_v3.sql
-- Adds the account layer of the mobile application to the running
-- prototype: people sign in, and the app shows how many grain stores
-- exist and how many stacks are inside each one.
--
--   users    - people who sign in to the mobile application
--   stores   - a grain store at a site        (1 store, M stacks)
--   stacks   - one stack of sacks in a store  (1 store, M stacks)
--
-- The columns and relationships match the target design in
-- schema.sql (Chapter 3, "System Design"):
--   store   CONTAINS   stack
--   store   USES       device
--   user    RESOLVES   alert
--
-- Safe to run more than once.
-- =====================================================================

USE maize_ews;

-- ---------------------------------------------------------------------
-- users - accounts for the mobile app
--   password_hash holds a bcrypt hash, never plain text.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  user_id       INT AUTO_INCREMENT PRIMARY KEY,
  username      VARCHAR(60)  NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name     VARCHAR(120) NULL,
  role          ENUM('ADMIN','STORE_MANAGER','OBSERVER')
                  NOT NULL DEFAULT 'STORE_MANAGER',
  phone         VARCHAR(20)  NULL,
  is_active     TINYINT(1)   NOT NULL DEFAULT 1,
  created_at    TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- stores - a grain store at the site
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stores (
  store_id     INT AUTO_INCREMENT PRIMARY KEY,
  name         VARCHAR(120) NOT NULL,
  location     VARCHAR(160) NULL,
  company      VARCHAR(120) NULL,
  capacity_bags INT         NULL,
  created_at   TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- stacks - one stack of sacks inside a store
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stacks (
  stack_id    INT AUTO_INCREMENT PRIMARY KEY,
  store_id    INT NOT NULL,
  label       VARCHAR(60)  NOT NULL,
  grain_type  VARCHAR(40)  DEFAULT 'maize',
  bag_count   INT          NULL,
  is_control  TINYINT(1)   NOT NULL DEFAULT 0,
  created_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_v3_stack_store
    FOREIGN KEY (store_id) REFERENCES stores(store_id)
    ON DELETE CASCADE,
  UNIQUE KEY uq_v3_store_stack (store_id, label)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- devices.store_id - which store a node watches (1 store, M devices)
-- ---------------------------------------------------------------------
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = 'maize_ews'
               AND TABLE_NAME = 'devices' AND COLUMN_NAME = 'store_id');
SET @sql := IF(@has = 0,
  'ALTER TABLE devices
      ADD COLUMN store_id INT NULL AFTER device_id,
      ADD CONSTRAINT fk_v3_device_store
        FOREIGN KEY (store_id) REFERENCES stores(store_id)
        ON DELETE SET NULL',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------------------------------------------------------------------
-- Who resolved an alert (proposal: "the user marks an alert")
-- ---------------------------------------------------------------------
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = 'maize_ews'
               AND TABLE_NAME = 'alerts' AND COLUMN_NAME = 'resolved_by');
SET @sql := IF(@has = 0,
  'ALTER TABLE alerts ADD COLUMN resolved_by INT NULL AFTER reading_id',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------------------------------------------------------------------
-- Seed data: the case-study store, its three stacks, and the node
-- that is already reporting. Every statement only inserts when the
-- row is missing, so the migration can be re-run.
-- ---------------------------------------------------------------------
INSERT INTO stores (name, location, company, capacity_bags)
SELECT 'Grain store 1', 'Lwanyonyi, Mukono',
       'Savannah Commodities Grain Processing Plant', 400
WHERE NOT EXISTS (SELECT 1 FROM stores);

INSERT INTO stacks (store_id, label, grain_type, bag_count, is_control)
SELECT s.store_id, t.label, 'maize', t.bags, t.ctrl
FROM stores s
JOIN (SELECT 'Stack A' AS label, 150 AS bags, 0 AS ctrl UNION ALL
      SELECT 'Stack B', 120, 0 UNION ALL
      SELECT 'Control (dry)', 30, 1) t
WHERE s.name = 'Grain store 1'
  AND NOT EXISTS (SELECT 1 FROM stacks st
                  WHERE st.store_id = s.store_id AND st.label = t.label);

UPDATE devices d
  JOIN stores s ON s.name = 'Grain store 1'
   SET d.store_id = s.store_id
 WHERE d.store_id IS NULL;

-- ---------------------------------------------------------------------
-- Demo accounts. Both use the bcrypt hash of their own password.
--   admin  / admin123
--   mwiza  / mwiza123
-- Delete them before any real deployment.
-- ---------------------------------------------------------------------
INSERT INTO users (username, password_hash, full_name, role)
SELECT 'admin',
       '$2b$10$oDAWV6SGfcwcevxbyPckyehEsmNmSyhQGeFZplxh7LXQBF/Jfa1kO',
       'Store Administrator', 'ADMIN'
WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'admin');

INSERT INTO users (username, password_hash, full_name, role)
SELECT 'mwiza',
       '$2b$10$zOGUEJYK.sUY63IzKt/YC.4CQ0tulp5FtL7Fp10LFbEQLLnJwx2Ji',
       'Mwiza Dorothy', 'STORE_MANAGER'
WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'mwiza');

SELECT 'migrate_v2_to_v3 complete' AS result;
