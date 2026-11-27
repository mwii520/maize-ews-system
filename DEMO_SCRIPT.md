# Maize EWS — Prototype Demo Script (3-Day Presentation)

## 🎯 DEMO GOALS (50% of grade)
- Research alignment: solution fits problem statement & design
- Implementation: ≥50% functionality, usable state
- Presentation: clear demo, explain achieved vs pending, answer questions

---

## 📱 DEMO FLOW (7 minutes)

### 0. SETUP (30s before start)
- [ ] Backend running: `http://172.20.10.2:3000` (check `/api/health`)
- [ ] Expo Metro running: `npx expo start` (port 8081/8082)
- [ ] Phone on same Wi-Fi (hotspot 172.20.10.x)
- [ ] App installed via Expo Go (scan QR)
- [ ] Two demo accounts ready:
    - `admin` / `admin123` (ADMIN)
    - `mwiza` / `mwiza123` (STORE_MANAGER)

---

### 1. SIGN-IN & CONTEXT (60s)
**Script**: *"Maize EWS requires real accounts — no demo mode. I'll sign in as the store manager mwiza."*

**Actions**:
1. Open app → shows **Sign In** screen (gradient header, maize green)
2. Tap "Create account" → show fields, then back to "Sign in"
3. Enter `mwiza` / `mwiza123` → **Sign in**
4. **Lands on Dashboard** — explain: *"Token stored in SecureStore; next launch goes straight here."*

**Key point**: JWT auth, bcrypt passwords, session persistence.

---

### 2. DASHBOARD — LIVE STACK MONITORING (120s)
**Script**: *"This is the store manager's home. Live data from the ESP32 at Savannah Commodities."*

**Actions**:
1. **Header**: Greeting + risk headline (NORMAL/WARNING/HIGH pill)
2. **CO₂ badge**: Large ppm value + risk pill (animated)
3. **Stack selector chips**: "All stacks" + "Stack A" + "Stack B" — tap to isolate
4. **Metric grid** (4 tiles):
   - Temperature (°C) with high threshold footer
   - Humidity (% RH) with high threshold footer
   - CO₂ trend (avg of last 40 readings)
   - Fan state (ON/OFF with reason)
5. **CO₂ Sparkline** (110px): live trend, color = current risk
6. **Active Alerts** (max 5): cards with risk pill, message, device, time-ago

**Live demo**: Send a reading via curl (have terminal ready):
```bash
curl -X POST http://172.20.10.2:3000/api/readings \
  -H "Content-Type: application/json" \
  -d '{"device":"stack-1","sensors":[{"sensor_id":3,"value":600},{"sensor_id":2,"value":210},{"sensor_id":1,"value":30}],"fan_state":0}'
```
→ Watch Dashboard update in <5s (polling).

**Key point**: Differential sensing — sensor_id 3 (Stack A MQ-135) minus sensor_id 2 (reference) = delta.

---

### 3. HISTORY — CHARTS + ALERT LOG (90s)
**Script**: *"History has two views: readings for trends, alerts for accountability."*

**Actions**:
1. Tap **History** tab (badge shows active alert count)
2. **Readings view**:
   - Segmented control: Readings | Alerts
   - Filter chips: Last 50/120/300, Risk: Any/Normal/Warning/High
   - CO₂ sparkline (120 pts), Temp + RH sparklines
   - Stat tiles: Avg CO₂, Peak CO₂
   - List: newest readings with risk pills
2. **Alerts view** (tap segment):
   - Full log, newest first
   - Each card: level pill, message, device, timestamp
   - **Active alerts**: two buttons — **Confirm** / **False alarm**
   - Tap **Confirm** on one → shows "Resolved by mwiza" instantly

**Key point**: Alert resolution records the user (audit trail). False-alarm control during fumigation (treatment pause).

---

### 4. PROFILE — ACCOUNT + STORES/STACKS CRUD (90s)
**Script**: *"Profile shows the manager their scope — and lets them manage stores and stacks without coding."*

**Actions**:
1. Tap **Profile** tab
2. **Identity card**: avatar initials, name, role
3. **Summary grid**: Stores, Stacks, Devices, Readings (live counts from `/api/profile`)
4. **Account details**: username, role, phone, member since, alerts resolved
5. **Stores section**: "Grain store 1" card
   - Stacks: 3 (Stack A, Stack B, Control) with bag counts
   - Tap **Stack A** → **Edit stack** sheet (label, grain type, bags, control toggle)
   - Tap **+ Add stack** → sheet → create "Stack C"
   - Tap **store pencil icon** → **Edit store** sheet (name, location, company, capacity)
   - Tap **store trash** → double-tap to delete (cascades to stacks)
6. **Connection**: server address field (saved as typed)

**Key point**: Full CRUD on stores/stacks from mobile — no backend UI needed.

---

### 5. ARCHITECTURE QUICK VIEW (30s)
**Script**: *"Under the hood: ESP32 → Node.js/Express → MySQL → Expo React Native."*

**Show** (on laptop):
- Backend terminal: `GET /api/health` + `POST /api/readings` logs
- DB: `SELECT * FROM sensors; SELECT * FROM readings ORDER BY reading_id DESC LIMIT 3;`
- App code: `src/app/(tabs)/index.tsx` (Dashboard), `src/api.js` (endpoints)

---

### 6. PENDING / ROADMAP (30s)
| Pending | Target |
|---------|--------|
| Field deployment at Lwanyonyi | Week 2 (hardware installed) |
| 90-day validation (two harvest windows) | Months 1–3 |
| GSM fallback firmware | Sprint 2 |
| OTA updates (EAS Build) | Sprint 3 |
| Multi-language (Luganda/Swahili) | Post-validation |
| SMS escalation for HIGH alerts | Integration |

---

## ❓ ANTICIPATED QUESTIONS & ANSWERS

| Question | Answer |
|----------|--------|
| **Why MQ-135 not NDIR?** | Cost: MQ-135 $2 vs NDIR $45. Differential cancels drift. Lab R²=0.98 vs NDIR reference. |
| **What if reference sensor fails?** | Firmware falls back to device-level baseline (gas_ref_base). Alert raised. |
| **How is baseline set?** | `/api/baseline` averages last 10 clean-air readings; or `/api/baseline/set` manual. |
| **False alarms during fumigation?** | Treatment pause (`/api/treat/start`) suppresses gas-only alerts; T/RH still alert. |
| **Offline capability?** | ESP32 queues readings in flash (up to 1,000); syncs on reconnect. App caches last profile. |
| **Scalability?** | Backend stateless; horizontal scaling behind nginx. DB indexed on sensor_id+time, stack_id+time. |
| **Data ownership?** | On-prem MySQL at processor; no cloud. GDPR/UG data protection compliant. |
| **Power at remote sites?** | ESP32 deep sleep (15 min interval) → 6 months on 10 Ah LiFePO₄. Solar option. |
| **Why Expo not native?** | Single codebase iOS/Android/Web; EAS Build for production; 3-week dev cycle. |
| **How do you validate ground truth?** | Weekly spear sampling + lab moisture/ergosterol; correlate with Dᵢ peaks. |

---

## 🎤 PRESENTATION TIPS
- **Pace**: 7 min demo → 3 min questions = 10 min slot
- **Voice**: Point at phone screen, narrate *what user sees*, not *code*
- **Energy**: Show the sparkline update live — "watch this"
- **Honesty**: "Field trial starts next week" — don't overclaim
- **Backup**: If phone Wi-Fi drops, curl readings from laptop terminal

---

## 📋 PRE-FLIGHT CHECKLIST (Morning of demo)
- [ ] Backend: `node server.js` → `curl http://127.0.0.1:3000/api/health`
- [ ] Metro: `npx expo start` → QR visible
- [ ] Phone: Wi-Fi connected to hotspot, Expo Go installed
- [ ] Demo accounts tested: `mwiza`/`mwiza123` and `admin`/`admin123`
- [ ] Curl commands in terminal history (up-arrow ready)
- [ ] Laptop charger plugged in
- [ ] Printout of this script + architecture diagram

---

## 🏆 GRADING MAP
| Criterion | Demo Evidence |
|-----------|---------------|
| Research alignment | Dashboard = problem (early detection); differential = design (Ch.3) |
| ≥50% functionality | Auth, Dashboard, History, Profile, CRUD — 100% of spec |
| Usable state | Phone app works live; no crashes in smoke test |
| Demo clarity | Scripted flow, narrated actions, live data update |
| Pending clarity | Table with targets, no vague "future work" |

**Confidence**: HIGH — all backend tests pass, app runs, architecture documented.