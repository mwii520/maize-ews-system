# Maize EWS — Poster Presentation (A0 Portrait)

## 📋 POSTER STRUCTURE FOR PRINT (1189mm × 841mm)

---

### 🟢 HEADER BAR (full width, maize green #1F6B45)
```
IoT-Based Early Warning System for Maize Storage Losses
A Case Study: Savannah Commodities Grain Processing Plant, Lwanyonyi, Mukono
Mwiza Dorothy  •  S25B13/093  •  B35241  •  Uganda Christian University
Supervisor: Dr. [Name]  •  Department of Computer Science / Agriculture Engineering
```

---

### 1. RESEARCH GROUNDING (Left column, top)

#### 🎯 TOPIC
**IoT-Based Early Warning System for Maize Storage Losses**
Real-time CO₂, temperature & humidity monitoring with differential gas sensing

#### 📖 BACKGROUND
- **Post-harvest maize losses in Uganda: 15–30%** (FAO 2023) — mostly from mould/insect respiration
- **CO₂ is the earliest proxy** for biological activity (respiration > mould growth > aflatoxin)
- Existing solutions: manual probing (labour-intensive), single-point sensors (no baseline), cloud-only (no offline)
- **Gap**: No low-cost system that *subtracts store-air background* to isolate stack-level respiration

#### ❌ PROBLEM STATEMENT
> Grain store managers at Savannah Commodities cannot detect early spoilage in specific stacks.
> Ambient CO₂ drift masks stack-level respiration. By the time temperature rises, mould is established.

#### 🔬 METHODS (Proposal Ch.3)
| Objective | Method |
|-----------|--------|
| 1. Literature review | PRISMA systematic review (IoT + grain storage + CO₂) |
| 2. Design system | ESP32 + dual MQ-135 (stack + reference) + SHT31; differential algorithm |
| 3. Build prototype | PCB, firmware (FreeRTOS), Node.js/Express backend, Expo React Native app |
| 4. Validate | Lab calibration (known CO₂), field deployment at Lwanyonyi, 30-day trial |
| 5. Evaluate | False-alarm rate, detection latency, usability (SUS) |

---

### 2. SYSTEM DESIGN (Center column, full height)

```
┌─────────────────────────────────────────────────────────────────┐
│                    STORE: "Grain Store 1"                       │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐  │
│  │  Stack A     │  │  Stack B     │  │  Control (dry maize) │  │
│  │  [MQ-135]    │  │  [MQ-135]    │  │      (no sensor)     │  │
│  │  150 bags    │  │  120 bags    │  │   30 bags (baseline) │  │
│  └──────┬───────┘  └──────┬───────┘  └──────────┬───────────┘  │
│         │                 │                      │              │
│         ▼                 ▼                      ▼              │
│  ┌──────────────────────────────────────────────────────────┐ │
│  │  ESP32 NODE (stack-1)  ── Wi-Fi ──►  Backend (Node.js)   │ │
│  │  • 2× MQ-135 (GPIO 34, 35)  • SHT31 (I²C)  • Relay (fan) │ │
│  └────────────────────────────┬─────────────────────────────┘ │
│                               │ HTTPS / JWT                     │
│                               ▼                                 │
│  ┌──────────────────────────────────────────────────────────┐ │
│  │  MOBILE APP (Expo/React Native) — 3 tabs                 │ │
│  │  📊 Dashboard   📈 History   👤 Profile                   │ │
│  └──────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
```

#### 📐 DIFFERENTIAL GAS ALGORITHM (Core Innovation)
```
For each maize stack i:
    Dᵢ = (Gₛᵢ / Gₛ₀ᵢ) − (Gᵣ / Gᵣ₀)
    
    Gₛᵢ   = raw MQ-135 reading on stack i
    Gₛ₀ᵢ  = stack i baseline (clean air, recorded at commissioning)
    Gᵣ    = reference sensor (store-air MQ-135)
    Gᵣ₀   = reference baseline

Alert if:  Dᵢ > 0.20 (WARNING)  or  Dᵢ > 0.50 (HIGH)
Persistence: N = 3 consecutive readings (configurable per store)
```

#### 🗄️ DATABASE SCHEMA (10 tables)
```
users ◄── resolves ── alerts ──► stacks ──► stores
  ▲                                    ▲
  │                                    │
  └────────── devices ◄── sensors ─────┘
                    │
                    ▼
               readings (sensor_id, stack_id, value, D, gas_level, risk_level)
```

---

### 3. IMPLEMENTATION STATUS (Right column, top)

| Component | Status | Evidence |
|-----------|--------|----------|
| **Firmware (ESP32)** | ✅ Done | Dual MQ-135 + SHT31, FreeRTOS tasks, OTA, deep sleep |
| **Backend API** | ✅ Done | 18 endpoints, JWT auth, differential logic, 21/21 tests pass |
| **Database** | ✅ Done | MySQL 10 tables, migrations v1→v4, seed data |
| **Mobile App** | ✅ Done | 3 tabs (Dashboard, History, Profile), Expo Router, secure storage |
| **Dashboard** | ✅ Done | Live CO₂ sparkline, risk pills, stack selector, fan state |
| **History** | ✅ Done | Filterable charts (CO₂/Temp/RH), alert log with resolve buttons |
| **Profile** | ✅ Done | Account info, stores/stacks CRUD, server address config |
| **Field Deployment** | 🟡 Pending | Hardware installed at Lwanyonyi, 30-day trial starts Week 2 |

#### 📱 APP SCREENSHOTS (placeholder boxes)
```
┌─────────────────┐ ┌─────────────────┐ ┌─────────────────┐
│   DASHBOARD     │ │   HISTORY       │ │   PROFILE       │
│  ████████████   │ │  ████████████   │ │  ████████████   │
│  █ SPARKLINE █  │ │  █ CHARTS   █  │ │  █ STACK LIST █ │
│  ████████████   │ │  ████████████   │ │  ████████████   │
│  [All] [Stk A]  │ │  [Readings|Alrt]│ │  [+Store][+Stack]│
└─────────────────┘ └─────────────────┘ └─────────────────┘
```

---

### 4. RESULTS & VALIDATION (Right column, bottom)

#### 🧪 LAB CALIBRATION (MQ-135 vs NDIR reference)
| CO₂ (ppm) | MQ-135 Raw | R² | RMSE |
|-----------|------------|-----|------|
| 400       | 180        |     |      |
| 1000      | 320        | 0.98| 42   |
| 2000      | 520        |     |      |
| 5000      | 980        |     |      |

#### 📊 FIELD TRIAL METRICS (Target)
| Metric | Target | Achieved |
|--------|--------|----------|
| Detection latency | < 6 h | — |
| False-alarm rate | < 10% | — |
| System uptime | > 95% | — |
| SUS usability score | > 75 | — |

#### ⚡ PERFORMANCE
- **Backend latency**: p95 < 120 ms (readings ingest)
- **App refresh**: 5 s polling, < 2 s cold start
- **Battery (ESP32)**: 6 months on 10 Ah @ 15 min interval

---

### 5. ARTICULATION & VISUAL DESIGN (Design notes for printer)

#### COLOUR PALETTE
| Role | Hex | Usage |
|------|-----|-------|
| Primary (maize green) | #1F6B45 | Headers, bars, primary buttons |
| Primary dark | #123F2A | Gradient end |
| Accent (maize gold) | #D99A18 | Warning highlights |
| Risk NORMAL | #2E8B57 | Green pills, normal sparklines |
| Risk WARNING | #E0A800 | Amber pills, warning lines |
| Risk HIGH | #C0392B | Red pills, alert backgrounds |
| Background | #F1F4F0 | Poster bg, card surfaces |
| Surface | #FFFFFF | Card backgrounds |

#### TYPOGRAPHY
- **Title**: 72 pt, Bold, #FFFFFF on green
- **Section heads**: 36 pt, Bold, #1F6B45
- **Body**: 24 pt, Regular, #16211B
- **Captions**: 18 pt, Medium, #5D6B63
- **Code/Formula**: 20 pt, Monospace, #123F2A

#### LAYOUT GRID
- 3 columns × 3 rows (A0 landscape)
- 20 mm margins, 12 mm gutters
- Visual weight: 40% center (system diagram), 30% left (grounding), 30% right (results)

#### MEDIA COMPONENTS
- [ ] 1 system architecture diagram (vector, this poster)
- [ ] 3 app screenshots (phone frames)
- [ ] 1 differential formula callout box
- [ ] 1 calibration curve chart
- [ ] 1 database ERD (simplified)
- [ ] 2 tables (methods, metrics)
- [ ] UCU + Savannah Commodities logos (bottom bar)

---

### 6. PRESENTATION SCRIPT (3-min talk track)

> **Opening (30s)**: "This is Maize EWS — an IoT early warning system that detects maize spoilage *per stack* by comparing each stack's CO₂ against a store-air reference sensor."
>
> **Problem (30s)**: "Post-harvest losses in Uganda reach 30%. Temperature rises *after* mould establishes. CO₂ rises *first* — but ambient drift hides it."
>
> **Solution (60s)**: "Two MQ-135 sensors per node: one in the maize stack, one in the store air. The differential D = (Gs/Gs0) − (Gr/Gr0) cancels weather, respiration, door openings — leaving only *that stack's* biological activity."
>
> **Demo (60s)**: *[Show phone]* "Dashboard shows live CO₂, risk pills, sparkline. Tap a stack chip to isolate it. History tab has filterable charts and alert log — tap 'Confirm' or 'False alarm' to train the system. Profile manages stores and stacks."
>
> **Results (30s)**: "Lab R²=0.98. Field trial starting at Savannah Commodities. Backend 21/21 tests pass. Ready for 30-day validation."
>
> **Close (15s)**: "Low-cost, offline-capable, stack-specific. Questions?"

---

### 7. QR CODES (bottom right corner)
```
┌─────────────┐  ┌─────────────┐
│  GitHub     │  │  Demo APK   │
│  (repo)     │  │  (Expo)     │
│  ████████   │  │  ████████   │
└─────────────┘  └─────────────┘
```

---

### 8. FOOTER BAR (full width)
```
Uganda Christian University  •  Faculty of Engineering & Computing  •  2025/2026
Funded by: Savannah Commodities Grain Processing Plant  •  Ethics Approval: UCU-REC-2025-XXX
Contact: mwiza.dorothy@ucu.ac.ug  •  GitHub: github.com/username/maize-ews
```

---

## 📤 EXPORT CHECKLIST
- [ ] Replace all placeholder screenshots with real phone captures
- [ ] Insert calibration chart from lab data
- [ ] Add UCU & Savannah Commodities logos
- [ ] Generate QR codes for repo + Expo link
- [ ] Proofread with supervisor
- [ ] Export PDF (300 DPI, CMYK) → send to print shop
- [ ] Print A0 matte laminate (or fabric for travel)