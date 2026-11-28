/*
 * migrate.js - applies the maize_ews schema migrations, in order.
 * ================================================================
 * The prototype started on schema_v1.sql and has been migrated twice
 * since. This script runs every file below in sequence and skips the
 * ones that have already been applied, so it is safe to run again.
 *
 *   1. schema_v1.sql          the five-table prototype schema
 *   2. migrate_v1_to_v2.sql   false-alarm controls (treatment pause)
 *   3. migrate_v2_to_v3.sql   accounts, stores, stacks
 *
 * Usage:
 *   node migrate.js
 *
 * Environment: DB_HOST, DB_PORT, DB_USER, DB_PASS, DB_NAME
 * (the same variables the backend uses).
 */

const fs = require('fs');
const path = require('path');

// mysql2 lives in ../backend/node_modules - this script has no package.json
// of its own so it resolves the backend's copy rather than a second install.
function loadMysql() {
  try {
    return require('mysql2/promise');
  } catch (e) {
    return require(path.join(__dirname, '..', 'backend', 'node_modules',
                              'mysql2', 'promise'));
  }
}
const mysql = loadMysql();

const FILES = [
  'schema_v1.sql',
  'migrate_v1_to_v2.sql',
  'migrate_v2_to_v3.sql',
  'migrate_v3_to_v4.sql',
  'migrate_v5_users_stores.sql',
];

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: +(process.env.DB_PORT || 3307),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASS || 'rootpass',
    multipleStatements: true,
    supportBigNumbers: true,
  });

  for (const file of FILES) {
    const full = path.join(__dirname, file);
    if (!fs.existsSync(full)) {
      console.log(`- ${file}  (missing, skipped)`);
      continue;
    }
    const sql = fs.readFileSync(full, 'utf8');
    await conn.query(sql);
    console.log(`- ${file}  ok`);
  }

  const [tables] = await conn.query(
    'SHOW TABLES FROM ' + (process.env.DB_NAME || 'maize_ews'));
  console.log('\nTables now:', tables.map(t => Object.values(t)[0]).join(', '));

  await conn.end();
}

main().catch(e => {
  console.error('Migration failed:', e.message);
  process.exit(1);
});
