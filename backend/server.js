/*
 * server.js - Maize Storage Early Warning System backend
 * =======================================================
 * Node.js service that receives readings from the ESP32 node (or the
 * simulator), stores them in MySQL, applies the risk rules of the
 * proposal Chapter 3 Section "Risk Rules", and creates alerts.
 *
 *   "An IoT-Based Early Warning System for Maize Storage Losses:
 *    A Case Study of Savannah Commodities Grain Processing Plant,
 *    Lwanyonyi, Mukono"
 *    Mwiza Dorothy - S25B13/093 - B35241 - Uganda Christian University
 *
 * Endpoints
 *   POST /api/readings            a node posts a reading
 *   POST /api/baseline            record clean-air baseline from last 10
 *   POST /api/baseline/set        set baseline directly (simulator)
 *   GET  /api/latest              latest reading
 *   GET  /api/alerts              recent alerts (?status=ACTIVE|CONFIRMED|FALSE_ALARM)
 *   POST /api/alerts/resolve      mark CONFIRMED or FALSE_ALARM
 *   GET  /api/fan                 fan action log
 *   GET  /api/rules               thresholds in force
 *   POST /api/rules               update thresholds
 *   GET  /api/treat               active "grain treated" pauses
 *   POST /api/treat/start         pause gas alerts (pesticide treatment)
 *   POST /api/treat/end           end the pause and ask for a new baseline
 *   GET  /api/stats               false-alarm and detection statistics
 *   POST /api/reset               clear readings, alerts, fan log, baselines
 *   GET  /api/health              liveness probe
 *
 * Accounts (Bearer token in the Authorization header)
 *   POST /api/auth/register       create an account
 *   POST /api/auth/login          sign in, returns a JWT
 *   GET  /api/auth/me             the signed-in user
 *   GET  /api/profile             user + store/stack/alert counts
 *   GET  /api/history             readings over time (?limit&risk&from&to)
 *   GET  /api/stores              stores, each with its stacks
 *   POST /api/stores              add a store
 *   PUT  /api/stores/:id          rename / move a store
 *   DELETE /api/stores/:id        remove a store (its stacks go too)
 *   POST /api/stores/:id/stacks   add a stack to a store
 *   PUT  /api/stacks/:id          edit a stack
 *   DELETE /api/stacks/:id        remove a stack
 *
 * Public routes (no token) are listed in PUBLIC_ROUTES below: the
 * device ingest path and the read-only status the built-in browser
 * page shows. Everything that changes state or exposes accounts
 * requires a valid token.
 *
 * Environment: DB_HOST, DB_PORT, DB_USER, DB_PASS, DB_NAME, PORT,
 *              JWT_SECRET
 */

const express = require('express');
const mysql = require('mysql2/promise');
const path = require('path');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const DB_NAME = process.env.DB_NAME || 'maize_ews';
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: +(process.env.DB_PORT || 3307),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || 'rootpass',
  database: DB_NAME,
  connectionLimit: 5,
  waitForConnections: true,
});

const app = express();
app.use(express.json());
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

/* ------------------------------------------------------------------ */
/* Accounts                                                             */
/* ------------------------------------------------------------------ */
const JWT_SECRET = process.env.JWT_SECRET ||
  'maize-ews-dev_secret_change_me_before_deploying';
if (!process.env.JWT_SECRET) {
  console.warn('JWT_SECRET not set - using the built-in development secret.');
}

const PUBLIC_ROUTES = [
  // device ingest (the ESP32 and the simulator have no account)
  ['POST', /^\/api\/readings$/],
  ['POST', /^\/api\/baseline(\/set)?$/],
  // signing in and creating an account
  ['POST', /^\/api\/auth\/(login|register)$/],
  // liveness probe
  ['GET', /^\/api\/health$/],
  // read-only status shown by backend/public/index.html
  ['GET', /^\/api\/(latest|alerts|fan|rules)$/],
];
const isPublic = (method, p) =>
  PUBLIC_ROUTES.some(([m, re]) => m === method && re.test(p));

/* Accepts "Authorization: Bearer <token>" or ?token=<token>. */
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7)
    : (typeof req.query.token === 'string' ? req.query.token : '');
  if (!token) return res.status(401).json({ error: 'Sign in required.' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) {
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }
}

/* Applied before the routes so no endpoint is forgotten.
   req.url is stripped of the "/api" mount prefix, so match on
   originalUrl instead. */
app.use('/api', (req, res, next) => {
  const p = req.originalUrl.split('?')[0];
  return isPublic(req.method, p) ? next() : requireAuth(req, res, next);
});

const issueToken = (u) => jwt.sign(
  { sub: u.user_id, username: u.username, role: u.role },
  JWT_SECRET, { expiresIn: '30d' });

const publicUser = (u) => ({
  user_id: u.user_id, username: u.username, full_name: u.full_name,
  role: u.role, phone: u.phone, created_at: u.created_at,
});

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,60}$/;

/* Create an account. Passwords are bcrypt-hashed, never stored plain. */
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username = '', password = '', full_name = null,
            phone = null, role = 'STORE_MANAGER' } = req.body || {};
    if (!USERNAME_RE.test(username))
      return res.status(400).json({
        error: 'Username must be 3-60 characters: letters, numbers, . _ -' });
    if (typeof password !== 'string' || password.length < 6)
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    if (!['ADMIN', 'STORE_MANAGER', 'OBSERVER'].includes(role))
      return res.status(400).json({ error: 'Unknown role.' });
    if (role === 'ADMIN') {
      const [[a]] = await pool.query(
        "SELECT COUNT(*) n FROM users WHERE role='ADMIN'");
      if (a.n > 0)
        return res.status(403).json({
          error: 'An administrator already exists. Ask them to create admin accounts.' });
    }

    const hash = await bcrypt.hash(password, 10);
    const [r] = await pool.query(
      `INSERT INTO users (username, password_hash, full_name, phone, role)
       VALUES (?,?,?,?,?)`,
      [username, hash, full_name, phone, role]);
    const [[u]] = await pool.query('SELECT * FROM users WHERE user_id=?',
                                   [r.insertId]);
    res.status(201).json({ token: issueToken(u), user: publicUser(u) });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ error: 'That username is already taken.' });
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username = '', password = '' } = req.body || {};
    const [[u]] = await pool.query(
      'SELECT * FROM users WHERE username=?', [username]);
    // Same message for "no such user" and "wrong password".
    const ok = u && u.is_active && await bcrypt.compare(password, u.password_hash);
    if (!ok)
      return res.status(401).json({ error: 'Incorrect username or password.' });
    res.json({ token: issueToken(u), user: publicUser(u) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

/* Re-read the account so a profile edit shows up immediately. */
async function currentUser(req) {
  const [[u]] = await pool.query('SELECT * FROM users WHERE user_id=?',
                                 [req.user.sub]);
  return u || null;
}

app.get('/api/auth/me', async (req, res) => {
  try {
    const u = await currentUser(req);
    if (!u) return res.status(401).json({ error: 'Account not found.' });
    res.json(publicUser(u));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ------------------------------------------------------------------ */
/* Stores and stacks (profile: how many of each)                       */
/* ------------------------------------------------------------------ */
async function storeList() {
  const [stores] = await pool.query(
    `SELECT s.*,
            (SELECT COUNT(*) FROM stacks  st WHERE st.store_id = s.store_id) AS stack_count,
            (SELECT COUNT(*) FROM devices d WHERE d.store_id = s.store_id)   AS device_count
       FROM stores s
      ORDER BY s.name`);
  const [stacks] = await pool.query(
    'SELECT * FROM stacks ORDER BY store_id, label');
  const [[totals]] = await pool.query(
    `SELECT (SELECT COUNT(*) FROM stores) AS stores,
            (SELECT COUNT(*) FROM stacks) AS stacks,
            (SELECT COUNT(*) FROM devices) AS devices`);
  return {
    total_stores: totals.stores,
    total_stacks: totals.stacks,
    total_devices: totals.devices,
    stores: stores.map(s => ({
      ...s,
      stacks: stacks.filter(st => st.store_id === s.store_id),
    })),
  };
}

app.get('/api/stores', async (req, res) => {
  try { res.json(await storeList()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

const clean = (v, max) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
const asInt = (v) =>
  (v === null || v === undefined || v === '' || isNaN(+v)) ? null : Math.trunc(+v);

app.post('/api/stores', async (req, res) => {
  try {
    const b = req.body || {};
    if (!clean(b.name, 120))
      return res.status(400).json({ error: 'A store name is required.' });
    const [r] = await pool.query(
      'INSERT INTO stores (name, location, company, capacity_bags) VALUES (?,?,?,?)',
      [clean(b.name, 120), clean(b.location, 160), clean(b.company, 120),
       asInt(b.capacity_bags)]);
    res.status(201).json({ ok: true, store_id: r.insertId, ...(await storeList()) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/stores/:id', async (req, res) => {
  try {
    const b = req.body || {};
    const [r] = await pool.query(
      `UPDATE stores SET name=COALESCE(?,name), location=COALESCE(?,location),
              company=COALESCE(?,company), capacity_bags=COALESCE(?,capacity_bags)
        WHERE store_id=?`,
      [clean(b.name, 120), clean(b.location, 160), clean(b.company, 120),
       asInt(b.capacity_bags), +req.params.id]);
    if (!r.affectedRows) return res.status(404).json({ error: 'Store not found.' });
    res.json({ ok: true, ...(await storeList()) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/stores/:id', async (req, res) => {
  try {
    const [r] = await pool.query('DELETE FROM stores WHERE store_id=?',
                                 [+req.params.id]);
    if (!r.affectedRows) return res.status(404).json({ error: 'Store not found.' });
    res.json({ ok: true, ...(await storeList()) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/stores/:id/stacks', async (req, res) => {
  try {
    const b = req.body || {};
    if (!clean(b.label, 60))
      return res.status(400).json({ error: 'A stack label is required.' });
    const [r] = await pool.query(
      `INSERT INTO stacks (store_id, label, grain_type, bag_count, is_control)
       VALUES (?,?,?,?,?)`,
      [+req.params.id, clean(b.label, 60), clean(b.grain_type, 40) || 'maize',
       asInt(b.bag_count), b.is_control ? 1 : 0]);
    res.status(201).json({ ok: true, stack_id: r.insertId, ...(await storeList()) });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ error: 'That stack already exists in the store.' });
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/stacks/:id', async (req, res) => {
  try {
    const b = req.body || {};
    const [r] = await pool.query(
      `UPDATE stacks SET label=COALESCE(?,label), grain_type=COALESCE(?,grain_type),
              bag_count=COALESCE(?,bag_count), is_control=COALESCE(?,is_control)
        WHERE stack_id=?`,
      [clean(b.label, 60), clean(b.grain_type, 40), asInt(b.bag_count),
       b.is_control === undefined ? null : (b.is_control ? 1 : 0), +req.params.id]);
    if (!r.affectedRows) return res.status(404).json({ error: 'Stack not found.' });
    res.json({ ok: true, ...(await storeList()) });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ error: 'That stack already exists in the store.' });
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/stacks/:id', async (req, res) => {
  try {
    const [r] = await pool.query('DELETE FROM stacks WHERE stack_id=?',
                                 [+req.params.id]);
    if (!r.affectedRows) return res.status(404).json({ error: 'Stack not found.' });
    res.json({ ok: true, ...(await storeList()) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ------------------------------------------------------------------ */
/* Profile: the signed-in user plus the counts the app displays        */
/* ------------------------------------------------------------------ */
app.get('/api/profile', async (req, res) => {
  try {
    const u = await currentUser(req);
    if (!u) return res.status(401).json({ error: 'Account not found.' });
    const summary = await storeList();
    const [[alertCounts]] = await pool.query(
      `SELECT SUM(status='ACTIVE') AS active,
              SUM(status='CONFIRMED') AS confirmed,
              SUM(status='FALSE_ALARM') AS false_alarms,
              COUNT(*) AS total FROM alerts`);
    const [[readingCount]] = await pool.query(
      'SELECT COUNT(*) AS n, MAX(recorded_at) AS last_at FROM readings');
    res.json({
      user: publicUser(u),
      counts: {
        stores: summary.total_stores,
        stacks: summary.total_stacks,
        devices: summary.total_devices,
        alerts: alertCounts,
        readings: readingCount.n,
        last_reading_at: readingCount.last_at,
      },
      stores: summary.stores,
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ------------------------------------------------------------------ */
/* History: readings over time for the charts and the log              */
/* ------------------------------------------------------------------ */
app.get('/api/history', async (req, res) => {
  try {
    const limit = Math.min(500, Math.max(1, +(req.query.limit || 120)));
    const offset = Math.max(0, +(req.query.offset || 0));
    const risk = req.query.risk;
    if (risk !== undefined &&
        !['NORMAL', 'WARNING', 'HIGH'].includes(risk))
      return res.status(400).json({ error: 'risk must be NORMAL, WARNING or HIGH' });
    const from = req.query.from ? new Date(req.query.from) : null;
    const to = req.query.to ? new Date(req.query.to) : null;
    if ((req.query.from && isNaN(from)) || (req.query.to && isNaN(to)))
      return res.status(400).json({ error: 'from/to must be a date the server understands' });

    const where = [];
    const args = [];
    if (risk) { where.push('risk_level=?'); args.push(risk); }
    if (from && !isNaN(from)) { where.push('recorded_at>=?'); args.push(from); }
    if (to && !isNaN(to)) { where.push('recorded_at<=?'); args.push(to); }
    const sql = (extra) =>
      'SELECT r.*, d.name AS device,'
      + ' r.gas_stack AS co2_ppm, r.temperature AS temperature_c,'
      + ' r.humidity AS humidity_rh'
      + ' FROM readings r JOIN devices d USING(device_id)'
      + (where.length ? ' WHERE ' + where.join(' AND ') : '') + extra;

    const [rows] = await pool.query(
      sql(' ORDER BY r.reading_id DESC LIMIT ? OFFSET ?'),
      [...args, limit, offset]);
    const [[{ total }]] = await pool.query(
      'SELECT COUNT(*) AS total FROM readings'
      + (where.length ? ' WHERE ' + where.join(' AND ') : ''), args);

    res.json({ rows, total, limit, offset,
               range: rows.length
                 ? { first: rows[rows.length - 1].recorded_at,
                     last: rows[0].recorded_at } : null });
  } catch (e) { res.status(500).json({ error: e.message }); }
});


/* ------------------------------------------------------------------ */
/* Risk helpers                                                        */
/* ------------------------------------------------------------------ */
const RANK = { NORMAL: 0, WARNING: 1, HIGH: 2 };
const worst = (...l) => l.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'NORMAL');
const band = (v, w, h) => (v > h ? 'HIGH' : v > w ? 'WARNING' : 'NORMAL');

async function getDevice(name) {
  await pool.query('INSERT IGNORE INTO devices (name) VALUES (?)', [name]);
  const [[d]] = await pool.query('SELECT * FROM devices WHERE name=?', [name]);
  return d;
}

async function latestRule() {
  const [[r]] = await pool.query(
    'SELECT * FROM risk_rules ORDER BY rule_id DESC LIMIT 1');
  return r || {
    temp_warn: 25, temp_high: 28, hum_warn: 65, hum_high: 70,
    gas_warn: 0.20, gas_high: 0.50, n_readings: 3, fan_on: 28, fan_off: 26,
  };
}

/* True while a "grain treated" pause is in force for this device.     */
async function activeTreatment(deviceId) {
  const [[t]] = await pool.query(
    `SELECT * FROM treatments
      WHERE device_id=? AND status='ACTIVE'
        AND (started_at + INTERVAL duration_min MINUTE) > NOW()
      ORDER BY treatment_id DESC LIMIT 1`, [deviceId]);
  if (t) return t;
  // Clean up a pause that has run out so it never blocks again.
  await pool.query(
    `UPDATE treatments SET status='ENDED', ended_at=NOW()
      WHERE device_id=? AND status='ACTIVE'
        AND (started_at + INTERVAL duration_min MINUTE) <= NOW()`, [deviceId]);
  return null;
}

/* ------------------------------------------------------------------ */
/* POST /api/readings - the ESP32 node or the simulator sends data     */
/* ------------------------------------------------------------------ */
/* Accepts two formats:
 *   A) New per-sensor format (preferred):
 *      { device: "stack-1", sensors: [
 *        { sensor_id: 1, value: 24.5 },   // TEMP_HUM temperature
 *        { sensor_id: 1, value: 62.0 },   // TEMP_HUM humidity (same sensor, two readings)
 *        { sensor_id: 3, value: 420 },    // GAS_STACK for Stack A
 *        { sensor_id: 4, value: 380 },    // GAS_STACK for Stack B
 *        { sensor_id: 2, value: 210 }     // GAS_REF (store air reference)
 *      ], fan_state: 0 }
 *
 *   B) Legacy flat format (backward compatible):
 *      { device: "stack-1", temperature, humidity, gas_stack, gas_ref, gas_stack2?, fan_state }
 */
app.post('/api/readings', async (req, res) => {
  try {
    const b = req.body || {};
    const deviceName = b.device || 'stack-1';
    const fan_state = b.fan_state || 0;

    const d = await getDevice(deviceName);
    const r = await latestRule();
    const treat = await activeTreatment(d.device_id);

    /* Resolve the device's sensors. */
    const [sensors] = await pool.query(
      `SELECT s.*, st.label AS stack_label, st.is_control
         FROM sensors s
         LEFT JOIN stacks st ON st.stack_id = s.stack_id
        WHERE s.device_id = ? AND s.is_active = 1`,
      [d.device_id]);

    if (!sensors.length) {
      return res.status(400).json({ error: 'No active sensors on this device' });
    }

    /* Temperature and humidity are kept OUT of the gas value map so both
       can live on one TEMP_HUM sensor without overwriting each other. */
    let tempVal = null;
    let humVal  = null;
    const values = new Map();  // gas sensor_id -> value
    const tempHum = sensors.find(x => x.sensor_type === 'TEMP_HUM');

    if (Array.isArray(b.sensors)) {
      for (const s of b.sensors) {
        if (typeof s.sensor_id !== 'number' || typeof s.value !== 'number') continue;
        const meta = sensors.find(x => x.sensor_id === s.sensor_id);
        if (!meta) continue;
        if (meta.sensor_type === 'TEMP_HUM') {
          const u    = String(s.unit || meta.unit || '').toLowerCase();
          const kind = String(s.kind || s.quantity || '').toLowerCase();
          if (kind === 'humidity' || kind === 'rh' || u === '%' || u === 'rh') humVal = s.value;
          else if (tempVal === null) tempVal = s.value;  // first entry = temperature
          else                       humVal  = s.value;  // second entry = humidity
        } else {
          values.set(s.sensor_id, s.value);
        }
      }
    } else {
      /* Legacy flat format: temperature and humidity come in by name. */
      if (typeof b.temperature === 'number') tempVal = b.temperature;
      if (typeof b.humidity === 'number')    humVal  = b.humidity;

      const gasRef    = sensors.find(x => x.sensor_type === 'GAS_REF');
      const gasStacks = sensors.filter(x => x.sensor_type === 'GAS_STACK');
      if (typeof b.gas_ref === 'number' && gasRef) values.set(gasRef.sensor_id, b.gas_ref);
      if (typeof b.gas_stack === 'number' && gasStacks[0]) values.set(gasStacks[0].sensor_id, b.gas_stack);
      if (typeof b.gas_stack2 === 'number' && gasStacks[1]) values.set(gasStacks[1].sensor_id, b.gas_stack2);
    }

    if (!values.size && tempVal === null && humVal === null) {
      return res.status(400).json({ error: 'No valid sensor values provided' });
    }

    /* Pull the reference (control) sensor value for this store. */
    const refSensor = sensors.find(x => x.sensor_type === 'GAS_REF');
    const refValue = refSensor ? (values.get(refSensor.sensor_id) ?? null) : null;

    /* For each stack sensor, compute differential and risk level. */
    const stackSensors = sensors.filter(x => x.sensor_type === 'GAS_STACK');
    const tempLevel = tempVal !== null ? band(tempVal, r.temp_warn, r.temp_high) : 'NORMAL';
    const humLevel  = humVal  !== null ? band(humVal,  r.hum_warn,  r.hum_high)  : 'NORMAL';

    const inserted = [];

    for (const ss of stackSensors) {
      const raw = values.get(ss.sensor_id);
      if (raw === undefined) continue;

      /* Differential: stack raw counts minus reference raw counts (simple delta).
         NB the MQ-135 gives a relative change, not calibrated CO2 ppm. */
      const delta = refValue !== null ? raw - refValue : null;

      /* Baseline from sensor.baseline (if set) - fall back to device-level base. */
      const baseStack = ss.baseline || d.gas_stack_base;
      const baseRef   = refSensor?.baseline || d.gas_ref_base;

      /* Normalised rise: (raw/baseStack) - (ref/baseRef) - same formula as proposal. */
      let D = null;
      if (raw && baseStack && refValue && baseRef) {
        D = raw / baseStack - refValue / baseRef;
      }

      /* Persistence check: last N readings for this sensor. */
      const [prev] = await pool.query(
        `SELECT gas_d AS v FROM readings
           WHERE sensor_id = ? AND gas_d IS NOT NULL
           ORDER BY reading_id DESC LIMIT ?`,
        [ss.sensor_id, Math.max(0, r.n_readings - 1)]);
      const lastD = [D, ...prev.map(p => p.v)].filter(x => x !== null);

      let gasLevel = 'NORMAL';
      if (lastD.length >= r.n_readings) {
        if (lastD.every(x => x > r.gas_high)) gasLevel = 'HIGH';
        else if (lastD.every(x => x > r.gas_warn)) gasLevel = 'WARNING';
      }

      let risk = worst(tempLevel, humLevel, gasLevel);
      if (gasLevel !== 'NORMAL' && humVal !== null && humVal > r.hum_high) risk = 'HIGH';

      /* Store the reading with sensor_id and stack_id (denormalised). */
      const [ins] = await pool.query(
        `INSERT INTO readings
           (device_id, sensor_id, stack_id, value, unit,
            temperature, humidity, gas_stack, gas_ref,
            gas_d, temp_level, hum_level, gas_level, risk_level, fan_state)
         VALUES (?,?,?,?,?, ?,?,?,?, ?,?,?,?,?,?)`,
        [d.device_id, ss.sensor_id, ss.stack_id,
         raw, ss.unit || 'counts',
         tempVal, humVal, raw, refValue,
         D, tempLevel, humLevel, gasLevel, risk, fan_state ? 1 : 0]);

      inserted.push({ sensor_id: ss.sensor_id, stack_id: ss.stack_id, reading_id: ins.insertId,
                      raw, delta, D, gasLevel, risk, stack_label: ss.stack_label });
    }

    /* Also store the reference and temp/hum readings for history. */
    if (refSensor && refValue !== null) {
      await pool.query(
        `INSERT INTO readings (device_id, sensor_id, value, unit, gas_ref, fan_state)
         VALUES (?,?,?,?,?,?)`,
        [d.device_id, refSensor.sensor_id, refValue, refSensor.unit || 'counts', refValue, fan_state ? 1 : 0]);
    }
    if (tempHum && tempVal !== null) {
      await pool.query(
        `INSERT INTO readings (device_id, sensor_id, value, unit, temperature, fan_state)
         VALUES (?,?,?,?,?,?)`,
        [d.device_id, tempHum.sensor_id, tempVal, tempHum.unit || 'C', tempVal, fan_state ? 1 : 0]);
    }
    if (tempHum && humVal !== null) {
      await pool.query(
        `INSERT INTO readings (device_id, sensor_id, value, unit, humidity, fan_state)
         VALUES (?,?,?,?,?,?)`,
        [d.device_id, tempHum.sensor_id, humVal, '%', humVal, fan_state ? 1 : 0]);
    }

    /* Record device reachability. */
    if (b.mac || b.fw) {
      await pool.query(
        'UPDATE devices SET last_seen_at=NOW(), mac_address=COALESCE(?,mac_address), firmware_ver=COALESCE(?,firmware_ver) WHERE device_id=?',
        [b.mac || null, b.fw || null, d.device_id]);
    }

    /* Alert logic: check each stack's gas_level rise vs. its own previous. */
    for (const ins of inserted) {
      const [[prevR]] = await pool.query(
        `SELECT gas_level FROM readings
           WHERE sensor_id = ? AND reading_id < ?
           ORDER BY reading_id DESC LIMIT 1`,
        [ins.sensor_id, ins.reading_id]);
      const prevGas = prevR ? prevR.gas_level : 'NORMAL';

      if (RANK[ins.gasLevel] > RANK[prevGas] && ins.D !== null) {
        const gasOnly = true;
        if (treat && gasOnly) {
          /* suppressed during treatment - do not alert */
        } else {
          await pool.query(
            `INSERT INTO alerts
               (device_id, stack_id, reading_id, level, message, grain_treated)
             VALUES (?,?,?,?,?,?)`,
            [d.device_id, ins.stack_id, ins.reading_id, ins.gasLevel,
             `${ins.gasLevel} gas rise on ${ins.stack_label || 'stack'}: D=${ins.D.toFixed(2)} (raw ${ins.raw}, ref ${refValue})`,
             treat ? 1 : 0]);
        }
      }
    }

    /* Temperature/humidity alerts (store-wide, not per-stack). */
    const anchorId = inserted[0]?.reading_id ?? 0;
    const envChecks = [
      { col: 'temp_level', name: 'temperature', level: tempLevel, value: tempVal, unitTxt: '°C' },
      { col: 'hum_level',  name: 'humidity',    level: humLevel,  value: humVal,  unitTxt: '% RH' },
    ];
    for (const e of envChecks) {
      if (e.value === null || RANK[e.level] === 0) continue;
      const [[prevE]] = await pool.query(
        `SELECT ${e.col} AS lvl FROM readings
          WHERE device_id = ? AND ${e.col} IS NOT NULL AND reading_id < ?
          ORDER BY reading_id DESC LIMIT 1`,
        [d.device_id, anchorId || 4294967295]);
      if (RANK[e.level] > RANK[prevE?.lvl || 'NORMAL']) {
        await pool.query(
          `INSERT INTO alerts (device_id, stack_id, reading_id, level, message, grain_treated)
           VALUES (?,?,?,?,?,?)`,
          [d.device_id, inserted[0]?.stack_id ?? null, anchorId || null, e.level,
           `${e.level} ${e.name}: ${e.value.toFixed(1)}${e.unitTxt}`, treat ? 1 : 0]);
      }
    }

    /* Fan change logging. */
    const [[lastFan]] = await pool.query(
      'SELECT action FROM fan_actions WHERE device_id=? ORDER BY action_id DESC LIMIT 1',
      [d.device_id]);
    const wasOn = lastFan ? lastFan.action === 'ON' : false;
    if (!!fan_state !== wasOn) {
      await pool.query(
        'INSERT INTO fan_actions (device_id,action,reason) VALUES (?,?,?)',
        [d.device_id, fan_state ? 'ON' : 'OFF',
         `temperature ${tempVal?.toFixed(1) ?? '?'}°C`]);
    }

    res.json({
      ok: true,
      risk: inserted[0]?.risk || 'NORMAL',
      tempLevel, humLevel,
      stacks: inserted.map(x => ({
        stack_id: x.stack_id,
        label: sensors.find(s => s.sensor_id === x.sensor_id)?.stack_label,
        raw: x.raw,
        delta: x.delta,
        D: x.D,
        gasLevel: x.gasLevel,
        risk: x.risk,
      })),
      treatment_active: !!treat,
      device: d.name,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

/* ------------------------------------------------------------------ */
/* Baseline                                                             */
/* ------------------------------------------------------------------ */
app.post('/api/baseline', async (req, res) => {
  try {
    const d = await getDevice(req.body.device || 'stack-1');
    const [[a]] = await pool.query(
      `SELECT AVG(gas_stack) s, AVG(gas_stack2) s2, AVG(gas_ref) r,
              COUNT(*) n FROM
        (SELECT gas_stack,gas_stack2,gas_ref FROM readings
          WHERE device_id=? ORDER BY reading_id DESC LIMIT 10) t`,
      [d.device_id]);
    if (!a.n) return res.status(400)
      .json({ error: 'No readings yet. Send some readings first.' });
    await pool.query(
      `UPDATE devices SET gas_stack_base=?, gas_stack2_base=?,
              gas_ref_base=?, baseline_at=NOW() WHERE device_id=?`,
      [a.s, a.s2, a.r, d.device_id]);
    res.json({ ok: true, gas_stack_base: a.s, gas_stack2_base: a.s2,
               gas_ref_base: a.r, samples: a.n });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/baseline/set', async (req, res) => {
  try {
    const { device = 'stack-1', gas_stack_base, gas_stack2_base = null,
            gas_ref_base } = req.body;
    const d = await getDevice(device);
    await pool.query(
      `UPDATE devices SET gas_stack_base=?, gas_stack2_base=?,
              gas_ref_base=?, baseline_at=NOW() WHERE device_id=?`,
      [gas_stack_base, gas_stack2_base, gas_ref_base, d.device_id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ------------------------------------------------------------------ */
/* Readings / alerts / fan                                              */
/* ------------------------------------------------------------------ */
app.get('/api/latest', async (req, res) => {
  try {
    /* Prefer the newest full stack reading (carries gas, temp, humidity
       and the risk verdict together). Fall back to the very latest row
       so an empty store still answers instead of null. */
    const [[row]] = await pool.query(
      `SELECT r.*, d.name AS device,
              r.gas_stack           AS co2_ppm,
              r.temperature         AS temperature_c,
              r.humidity            AS humidity_rh,
              d.gas_stack_base, d.gas_stack2_base, d.gas_ref_base
         FROM readings r JOIN devices d USING(device_id)
        WHERE r.stack_id IS NOT NULL AND r.gas_stack IS NOT NULL
        ORDER BY r.reading_id DESC LIMIT 1`);
    if (row) return res.json(row);
    const [[any]] = await pool.query(
      `SELECT r.*, d.name AS device,
              r.gas_stack   AS co2_ppm,
              r.temperature AS temperature_c,
              r.humidity    AS humidity_rh
         FROM readings r JOIN devices d USING(device_id)
        ORDER BY r.reading_id DESC LIMIT 1`);
    res.json(any || null);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/alerts', async (req, res) => {
  try {
    const status = req.query.status;
    const limit = Math.min(100, +(req.query.limit || 20));
    let sql = `SELECT a.*, d.name AS device,
                       u.username AS resolved_by_name
                  FROM alerts a
                  JOIN devices d USING(device_id)
             LEFT JOIN users u ON u.user_id = a.resolved_by`;
    const args = [];
    if (status) { sql += ' WHERE a.status=?'; args.push(status); }
    sql += ' ORDER BY a.alert_id DESC LIMIT ?';
    args.push(limit);
    const [rows] = await pool.query(sql, args);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* Mark an alert CONFIRMED or FALSE_ALARM (proposal: item 5). */
app.post('/api/alerts/resolve', async (req, res) => {
  try {
    const { alert_id, status, note } = req.body || {};
    if (!['CONFIRMED', 'FALSE_ALARM'].includes(status))
      return res.status(400)
        .json({ error: "status must be 'CONFIRMED' or 'FALSE_ALARM'" });
    const [r] = await pool.query(
      `UPDATE alerts SET status=?, resolved_at=NOW(), resolved_note=?,
              resolved_by=?
        WHERE alert_id=?`, [status, note || null, req.user.sub, alert_id]);
    if (!r.affectedRows)
      return res.status(404).json({ error: 'alert not found' });
    res.json({ ok: true, alert_id, status });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/fan', async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM fan_actions ORDER BY action_id DESC LIMIT 20');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ------------------------------------------------------------------ */
/* Rules                                                                */
/* ------------------------------------------------------------------ */
app.get('/api/rules', async (req, res) => {
  try { res.json(await latestRule()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/rules', async (req, res) => {
  try {
    const b = req.body || {};
    const cur = await latestRule();
    const next = {
      temp_warn: b.temp_warn ?? cur.temp_warn,
      temp_high: b.temp_high ?? cur.temp_high,
      hum_warn:  b.hum_warn  ?? cur.hum_warn,
      hum_high:  b.hum_high  ?? cur.hum_high,
      gas_warn:  b.gas_warn  ?? cur.gas_warn,
      gas_high:  b.gas_high  ?? cur.gas_high,
      n_readings: b.n_readings ?? cur.n_readings,
      fan_on:    b.fan_on    ?? cur.fan_on,
      fan_off:   b.fan_off   ?? cur.fan_off,
    };
    if (next.fan_off >= next.fan_on)
      return res.status(400).json({ error: 'fan_off must be below fan_on' });
    if (next.temp_high <= next.temp_warn || next.hum_high <= next.hum_warn)
      return res.status(400).json({ error: 'high limits must exceed warn limits' });
    await pool.query(
      `INSERT INTO risk_rules
         (temp_warn,temp_high,hum_warn,hum_high,gas_warn,gas_high,
          n_readings,fan_on,fan_off)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [next.temp_warn, next.temp_high, next.hum_warn, next.hum_high,
       next.gas_warn, next.gas_high, next.n_readings, next.fan_on, next.fan_off]);
    res.json({ ok: true, rules: next });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ------------------------------------------------------------------ */
/* "Grain treated" pause (proposal, false-alarm control item 4)         */
/* ------------------------------------------------------------------ */
app.get('/api/treat', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT t.*, d.name AS device FROM treatments t
         JOIN devices d USING(device_id)
        ORDER BY t.treatment_id DESC LIMIT 20`);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/treat/start', async (req, res) => {
  try {
    const { device = 'stack-1', duration_min = 240, reason = null,
            started_by = null } = req.body || {};
    if (!(duration_min > 0 && duration_min <= 10080))
      return res.status(400).json({ error: 'duration_min must be 1..10080' });
    const d = await getDevice(device);
    await pool.query(
      `UPDATE treatments SET status='ENDED', ended_at=NOW()
        WHERE device_id=? AND status='ACTIVE'`, [d.device_id]);
    const [r] = await pool.query(
      `INSERT INTO treatments (device_id,reason,duration_min,started_by)
       VALUES (?,?,?,?)`,
      [d.device_id, reason, duration_min, started_by]);
    res.json({ ok: true, treatment_id: r.insertId, device: d.name,
               duration_min,
               note: 'Gas alerts are paused. Temperature and humidity '
                   + 'alerts continue. Record a new baseline after airing.' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/treat/end', async (req, res) => {
  try {
    const { device = 'stack-1' } = req.body || {};
    const d = await getDevice(device);
    const [r] = await pool.query(
      `UPDATE treatments SET status='ENDED', ended_at=NOW()
        WHERE device_id=? AND status='ACTIVE'`, [d.device_id]);
    res.json({ ok: true, ended: r.affectedRows, device: d.name,
               action: 'Record a fresh clean-air baseline now: '
                     + 'POST /api/baseline' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ------------------------------------------------------------------ */
/* Statistics used by the Evaluation section of the report              */
/* ------------------------------------------------------------------ */
app.get('/api/stats', async (req, res) => {
  try {
    const [[counts]] = await pool.query(
      `SELECT
         SUM(status='ACTIVE')     AS active,
         SUM(status='CONFIRMED')  AS confirmed,
         SUM(status='FALSE_ALARM') AS false_alarms,
         COUNT(*)                 AS total
       FROM alerts`);
    const [[readings]] = await pool.query(
      `SELECT COUNT(*) AS n, MIN(recorded_at) AS first_at,
              MAX(recorded_at) AS last_at FROM readings`);
    const [[risks]] = await pool.query(
      `SELECT risk_level, COUNT(*) AS n FROM readings GROUP BY risk_level`);
    const [byRisk] = await pool.query(
      `SELECT risk_level, COUNT(*) AS n FROM readings GROUP BY risk_level`);
    const [treats] = await pool.query(
      `SELECT COUNT(*) AS n FROM treatments WHERE status='ENDED'`);
    res.json({
      alerts: { ...counts, false_alarm_rate:
        counts.total ? +(counts.false_alarms / counts.total).toFixed(3) : 0 },
      readings, risk_counts: byRisk, treatments_ended: treats[0].n,
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ------------------------------------------------------------------ */
/* Maintenance                                                          */
/* ------------------------------------------------------------------ */
app.post('/api/reset', async (req, res) => {
  try {
    if (req.user.role !== 'ADMIN')
      return res.status(403).json({ error: 'Only an administrator can clear the data.' });
    await pool.query('SET FOREIGN_KEY_CHECKS=0');
    for (const t of ['alerts', 'fan_actions', 'readings', 'treatments'])
      await pool.query(`TRUNCATE TABLE ${t}`);
    await pool.query('SET FOREIGN_KEY_CHECKS=1');
    await pool.query(
      `UPDATE devices SET gas_stack_base=NULL, gas_stack2_base=NULL,
              gas_ref_base=NULL, baseline_at=NULL`);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, db: 'up', time: new Date().toISOString() });
  } catch (e) { res.status(503).json({ ok: false, db: 'down', error: e.message }); }
});

/* ------------------------------------------------------------------ */
/* Start                                                                */
/* ------------------------------------------------------------------ */
const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Maize EWS backend: http://localhost:${PORT}`);
  console.log(`Database: ${process.env.DB_HOST || '127.0.0.1'}:${process.env.DB_PORT || 3307}/${DB_NAME}`);
});
