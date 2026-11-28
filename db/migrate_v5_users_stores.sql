-- =====================================================================
-- migrate_v5_users_stores.sql
-- Adds the multi-user layer:
--
--   users.location   where the account holder is based
--   stores.user_id   the account that owns the store and its stacks
--
-- Existing stores are assigned to the demo store manager (mwiza) so the
-- case-study data remains visible to that account and to the admin.
--
-- Safe to run more than once.
-- =====================================================================

USE maize_ews;

-- ---------------------------------------------------------------------
-- users.location
-- ---------------------------------------------------------------------
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = 'users' AND COLUMN_NAME = 'location');
SET @sql := IF(@has = 0,
  'ALTER TABLE users ADD COLUMN location VARCHAR(160) NULL AFTER phone',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------------------------------------------------------------------
-- stores.user_id - the owner of the store
-- ---------------------------------------------------------------------
SET @has := (SELECT COUNT(*) FROM information_schema.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE()
               AND TABLE_NAME = 'stores' AND COLUMN_NAME = 'user_id');
SET @sql := IF(@has = 0,
  'ALTER TABLE stores
     ADD COLUMN user_id INT NULL AFTER store_id,
     ADD INDEX idx_store_user (user_id),
     ADD CONSTRAINT fk_store_user
       FOREIGN KEY (user_id) REFERENCES users(user_id)
       ON DELETE CASCADE',
  'SELECT 1');
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ---------------------------------------------------------------------
-- Give the existing case-study store to the demo manager, and record
-- the site location on that account. Only fills empty values.
-- ---------------------------------------------------------------------
UPDATE stores
   SET user_id = (SELECT user_id FROM users WHERE username = 'mwiza' LIMIT 1)
 WHERE user_id IS NULL;

UPDATE users
   SET location = 'Lwanyonyi, Mukono'
 WHERE username = 'mwiza' AND (location IS NULL OR location = '');
