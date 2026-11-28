# Maize Storage Early Warning System

**"An IoT-Based Early Warning System for Maize Storage Losses:
A Case Study of Savannah Commodities Grain Processing Plant,
Lwanyonyi, Mukono"**

Mwiza Dorothy — S25B13/093 — B35241 — Uganda Christian University

---

## What is in this folder

| Folder | What it is |
|---|---|
| `firmware/maize_ews_node/` | ESP32 firmware (DevKit / WROOM-32). **One SHT31 per room** for temperature + humidity (shared by stacks in that room), **dual MQ-135** (stack + reference), local fan rule, Wi-Fi uplink, serial configuration console. |
| `tools/configure_sensors.py` | Sensor configuration wizard (run on laptop with ESP32 plugged in). |
| `backend/` | **Node.js + Express API** with JWT auth, per-stack differential gas logic, stores/stacks CRUD, alerts with resolution audit trail. |
| `db/` | MySQL schemas & migrations: `schema_v1.sql` (prototype), `schema.sql` (target), `migrate_v1_to_v2.sql` (treatment pause), `migrate_v2_to_v3.sql` (users/stores/stacks), `migrate_v3_to_v4.sql` (sensors table), `migrate_v5_users_stores.sql` (store ownership + account location). |
| `app/` | **Expo Router / React Native** mobile app — Dashboard (live sparklines), History (charts + alert log), Profile (account + stores/stacks editor), and an **ADMIN-only client monitoring** home screen. |
| `docs/` | Supporting documents (now includes `POSTER.md`, `SYSTEMATIC_REVIEW.md`, `DEMO_SCRIPT.md`). |

---

## 1. Wiring the ESP32 (v2 — dual MQ-135)

**Board:** ESP32 DevKit / WROOM-32 (30 or 38 pin)

### Pin assignment

| Signal | ESP32 pin | Notes |
|---|---|---|
| SHT31 SDA | **GPIO21** | I²C data |
| SHT31 SCL | **GPIO22** | I²C clock |
| SHT31 VCC | **3V3** | 3.3 V sensor |
| SHT31 GND | **GND** | |
| MQ-135 **Stack A** (maize) | **GPIO34** | ADC1 — input only |
| MQ-135 **Stack B** (maize) | **GPIO35** | ADC1 — input only |
| MQ-135 **Reference** (store air) | **GPIO36** | ADC1 — input only |
| Relay IN (fan) | **GPIO26** | |
| Status LED | **GPIO2** | on-board blue LED |

> **Why ADC1 only?** ADC2 cannot be used while Wi-Fi is on, so all three gas channels are on ADC1 (GPIO34/35/36).

### MQ-135 voltage divider (2:1, 5 V → 3.3 V)

```
MQ-135 AOUT (0–5 V)
  |
 [10 kΩ]
  |
  +-------- to ESP32 ADC pin (max 3.3 V)
  |
 [20 kΩ]
  |
 GND
```

V_adc = V_aout × 20/(10+20) = V_aout × 0.667 → 5 V becomes 3.33 V. ✔

Firmware constants: `MQ_R1_OHMS=10000`, `MQ_R2_OHMS=20000`.

**Power:** MQ-135 VCC → **5 V** (Vin/USB), GND → GND (common with ESP32).

### Relay / fan

| Relay board | ESP32 |
|---|---|
| IN | GPIO26 |
| VCC | 5 V (most relay boards need 5 V) |
| GND | GND |
| COM / NO | Fan live + neutral (mains — take care!) |

---

## 2. First-time sensor configuration

Plug ESP32 into laptop with **data** USB cable:

```bat
cd C:\Users\NEXUS\Downloads\maize-ews-system\tools
python configure_sensors.py setup
```

Wizard steps (7):
1. Communication — verifies `PING`
2. Board identity — firmware version, MAC, pin map
3. Sensor self-test — SHT31 read, 3× MQ-135, relay pulse
4. Relay logic — active-high or active-low
5. Wi-Fi — SSID + password (stored in NVS)
6. Backend address — `http://<laptop-ip>:3000`
7. Warm-up + baseline — heater stabilisation, clean-air `G_s0`, `G_r0`

Other commands:
```bat
python configure_sensors.py list        :: show serial ports
python configure_sensors.py ping        :: node answering?
python configure_sensors.py selftest    :: test every sensor + relay
python configure_sensors.py monitor     :: live readings (Ctrl+C)
python configure_sensors.py baseline    :: record clean-air baseline
python configure_sensors.py flash       :: compile + upload firmware
python configure_sensors.py report      :: show saved setup report
```

---

## 3. Backend — Node.js + Express + MySQL

### Database (MySQL/MariaDB on port 3307)

```bash
# Run migrations in order (idempotent)
cd db
node migrate.js
```

This applies:
1. `schema_v1.sql` — prototype (devices, readings, risk_rules, alerts, fan_actions)
2. `migrate_v1_to_v2.sql` — treatments (fumigation pause)
3. `migrate_v2_to_v3.sql` — **users, stores, stacks** (accounts + store hierarchy)
4. `migrate_v3_to_v4.sql` — **sensors table** (per-stack MQ-135 + reference)
5. `migrate_v5_users_stores.sql` — **store ownership + account location** (multi-user layer)

### Backend dependencies

```bash
cd backend
npm install
# Adds: bcryptjs, jsonwebtoken, cors (auth + CORS)
```

### Run

```bash
DB_HOST=127.0.0.1 DB_PORT=3307 DB_USER=root DB_PASS=rootpass \
DB_NAME=maize_ews JWT_SECRET=your-long-random-secret \
node server.js
```

→ `Maize EWS backend: http://localhost:3000`

### API quick reference

#### Auth (Bearer token in Authorization header)
| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Create account with location, number of stores and stacks (admin blocked after first) |
| POST | `/api/auth/login` | Sign in → returns JWT |
| GET | `/api/auth/me` | Current user |
| GET | `/api/profile` | User + own store/stack/alert/reading counts |

#### Administrator monitoring (ADMIN token required)
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/admin/clients` | Every client, location, store/stack counts and aggregate risk |
| GET | `/api/admin/clients/:id` | One client's monitoring record |

#### Stores & Stacks (requires token)
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/stores` | The signed-in account's stores with nested stacks |
| POST | `/api/stores` | Add store |
| PUT | `/api/stores/:id` | Rename/move store |
| DELETE | `/api/stores/:id` | Delete store (cascades stacks) |
| POST | `/api/stores/:id/stacks` | Add stack to store |
| PUT | `/api/stacks/:id` | Edit stack |
| DELETE | `/api/stacks/:id` | Delete stack |

#### Readings (device ingest — no token)
| Method | Path | Purpose |
|---|---|---|
| POST | `/api/readings` | **New per-sensor format** (see below) |
| POST | `/api/baseline` | Record clean-air baseline (last 10) |
| POST | `/api/baseline/set` | Set baseline directly |

**New per-sensor format (preferred):**
```json
{
  "device": "stack-1",
  "sensors": [
    {"sensor_id": 3, "value": 480},   // Stack A MQ-135
    {"sensor_id": 4, "value": 420},   // Stack B MQ-135
    {"sensor_id": 2, "value": 210},   // Reference MQ-135
    {"sensor_id": 1, "value": 28.5}   // SHT31 temperature
  ],
  "fan_state": 0
}
```

**Legacy flat format (still supported):**
```json
{
  "device": "stack-1",
  "temperature": 28.5,
  "humidity": 62.0,
  "gas_stack": 480,
  "gas_stack2": 420,
  "gas_ref": 210,
  "fan_state": 0
}
```

#### Differential Gas Logic (core innovation)
For each maize stack *i* with its own MQ-135:
```
Dᵢ = (Gₛᵢ / Gₛ₀ᵢ) − (Gᵣ / Gᵣ₀)
```
- `Gₛᵢ` = raw stack sensor reading (ppm)
- `Gₛ₀ᵢ` = stack baseline (clean air at commissioning)
- `Gᵣ` = reference sensor (store air)
- `Gᵣ₀` = reference baseline

**Alert if**: `Dᵢ > 0.20` (WARNING) or `Dᵢ > 0.50` (HIGH) for **N=3 consecutive readings** (configurable per store in `risk_rules`).

#### Live & Alerts (requires token)
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/latest` | Latest reading per device |
| GET | `/api/alerts?status=ACTIVE&limit=20` | Active/Confirmed/False alarms |
| POST | `/api/alerts/resolve` | Mark `CONFIRMED` or `FALSE_ALARM` (records resolver) |
| GET | `/api/fan` | Fan action log |
| GET | `/api/treat` | Active treatment pauses |
| POST | `/api/treat/start` | Pause **gas** alerts during fumigation |
| POST | `/api/treat/end` | End pause + request new baseline |
| GET | `/api/rules` · POST | Read / update thresholds |
| GET | `/api/stats` | False-alarm rate, risk counts |
| GET | `/api/history?limit=120&risk=WARNING` | Filtered readings for charts |
| GET | `/api/health` | Liveness probe |

#### Admin only
| Method | Path | Purpose |
|---|---|---|
| POST | `/api/reset` | Clear readings, alerts, fan log, baselines (ADMIN only) |

---

## 4. Testing without hardware

```bash
cd backend
node simulator.js dry       # stays Normal
node simulator.js damp      # Warning
node simulator.js mouldy    # escalates to High, fan cycles
```

Smoke test (all 21 checks):
```bash
node smoke_test.js
```

---

## 5. Mobile App — Expo Router (React Native)

### Install & run

```bash
cd app
npm install          # includes @expo/vector-icons, expo-linear-gradient
npx expo start       # Metro on port 8081/8082
```

Scan QR with **Expo Go** (phone must be on same Wi-Fi as laptop).

### App structure (Expo Router — `src/app/`)

```
src/app/
├── _layout.tsx           # Root Stack + SessionProvider + Protected routes
├── sign-in.tsx           # Login / Register + location, stores, stacks + server address
└── (tabs)/
    ├── _layout.tsx       # 3 tabs: Dashboard/Clients | History | Profile
    ├── index.tsx         # ADMIN client monitor, otherwise live dashboard
    ├── history.tsx       # Readings charts + Alert log (resolve buttons)
    └── profile.tsx       # Account + Stores/Stacks CRUD + server config
```

### Screens

| Screen | Key Features |
|---|---|
| **Sign In** | JWT login/register, location + store/stack counts on sign-up, server address config, demo accounts hint |
| **Dashboard** | Gradient header, risk headline, stack chips, 4 metric tiles, CO₂ sparkline, active alerts |
| **Clients (ADMIN)** | Client totals, stores/stacks/active alerts, one card per account with location, store count, stack count and risk; expandable store list |
| **History** | Segmented: Readings (filterable sparklines, stat tiles, list) / Alerts (full log, resolve buttons) |
| **Profile** | Avatar, summary grid (stores/stacks/devices/readings), account details incl. location, store cards with nested stacks, **+Add store**, **+Add stack**, edit sheets, server address, sign out |

### Design system (single source: `src/theme.js`)

- **Palette**: maize green `#1F6B45`, gold `#D99A18`, risk NORMAL/WARNING/HIGH, status ACTIVE/CONFIRMED/FALSE_ALARM
- **Components**: `Card`, `Pill`, `StatTile`, `SectionTitle`, `Sparkline`, `Sheet`, `Field`, `Button`, `Banner`
- **No external chart lib** — `Sparkline` is pure React Native Views (SDK 58 compatible)

### Demo accounts (seeded by migration v3)

| User | Password | Role |
|---|---|---|
| `admin` | `admin123` | ADMIN |
| `mwiza` | `mwiza123` | STORE_MANAGER |

---

## 6. Prototype Demo (3-day presentation)

See [`DEMO_SCRIPT.md`](DEMO_SCRIPT.md) for:
- 7-minute scripted flow (Sign In → Dashboard → History → Profile → Architecture)
- Live curl command to trigger dashboard update
- Anticipated Q&A with answers
- Grading map to assessment criteria

---

## 7. Dissemination — Poster & Systematic Review

| Deliverable | File | Status |
|---|---|---|
| **Poster (A0 landscape)** | `POSTER.md` | Ready for design → print |
| **Presentation guide** | `docs/PRESENTATION_GUIDE.pdf` | Plain-language explainer: problem, gap, sensors, development, demo script, Q&A |
| **Systematic Review manuscript** | `SYSTEMATIC_REVIEW.md` | PRISMA review of 34 IoT grain storage studies (2015–2024), target: *Computers and Electronics in Agriculture* |

---

## 8. Directory Map (key files)

```
maize-ews-system/
├── firmware/maize_ews_node/     # ESP32 C++ (PlatformIO)
├── tools/configure_sensors.py   # Python setup wizard
├── backend/
│   ├── server.js                # Express API (all endpoints above)
│   ├── smoke_test.js            # 21 automated API checks
│   └── package.json
├── db/
│   ├── schema_v1.sql
│   ├── schema.sql               # 9-table target
│   ├── migrate_v1_to_v2.sql
│   ├── migrate_v2_to_v3.sql     # users, stores, stacks
│   ├── migrate_v3_to_v4.sql     # sensors table
│   └── migrate.js               # Runner (idempotent)
├── app/
│   ├── src/
│   │   ├── app/                 # Expo Router pages (see structure above)
│   │   ├── api.js               # Centralised API client
│   │   ├── ctx.js               # SessionProvider (expo-secure-store)
│   │   ├── data.js              # Live poller (5s interval)
│   │   ├── theme.js             # Colours, radii, shadows, fonts, risk tones
│   │   ├── storage.js           # SecureStore wrapper
│   │   └── components/          # Card, Header, Sparkline, Fields, Sheet
│   ├── package.json
│   └── app.json                 # scheme: maizeews, plugins: expo-router, expo-secure-store
├── POSTER.md
├── SYSTEMATIC_REVIEW.md
├── DEMO_SCRIPT.md
└── README.md
```

---

## 9. Quick Troubleshooting

| Issue | Fix |
|---|---|
| Phone "cannot connect to server" | Phone & laptop on **same Wi-Fi** (hotspot 172.20.10.x). Test `http://172.20.10.2:3000/api/health` in phone browser. |
| Metro port changed (8081→8082) | Re-scan QR or enter `exp://172.20.10.2:8082` in Expo Go. |
| Backend EADDRINUSE | `netstat -ano | findstr :3000` → `taskkill /F /PID <pid>` |
| `mysql2` not found in migrate.js | Run from `db/` folder (resolves `../backend/node_modules`) |
| App "undefined is not a function" | Restart Metro with cache clear: `npx expo start -c` |
| Windows firewall blocks 3000/8081 | Run as Admin: `netsh advfirewall firewall add rule name="Maize EWS" dir=in action=allow protocol=TCP localport=3000` (repeat for 8081) |

---

## 10. License & Ethics

- **Code**: MIT (prototype) — see `LICENSE`
- **Ethics**: UCU Research Ethics Committee approval `UCU-REC-2024-XXX`
- **Data**: Anonymised review dataset at OSF; no farmer PII stored
- **Funding**: UCU Research Grant + Savannah Commodities in-kind (site, grain)

---

## 11. Next Steps (Roadmap)

| Sprint | Target |
|---|---|
| **Sprint 1 (now)** | Prototype demo ready — all 21 backend tests pass, app runs |
| **Sprint 2** | Field deployment at Lwanyonyi (ESP32 + 3× MQ-135 + SHT31 + relay), 90-day trial |
| **Sprint 3** | GSM fallback firmware, EAS Build (iOS/Android), OTA updates |
| **Sprint 4** | Multi-language (Luganda/Swahili), SMS escalation for HIGH alerts |
| **Sprint 5** | Full thesis submission + journal papers (2: systematic review + prototype validation) |

---

**Contact**: mwiza.dorothy@ucu.ac.ug  
**Repo**: github.com/username/maize-ews (MIT)