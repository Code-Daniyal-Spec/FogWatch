# FogWatch

**Sleep through the fog creep. Leave on the checkpoint.**

FogWatch replaces noisy, creeping Indian Railways winter-fog ETAs with **physical upstream station checkpoints**, **live road + station buffer lead times**, **looping voice alarms**, and **honest staleness checks**—built serverlessly on AWS (`ap-southeast-2`).

---

## The Problem

During winter fog on major Indian Railways corridors, trains experience cascading speed restrictions and signal delays. Standard ETA displays often creep forward 15–30 minutes at a time, causing passengers to either:
- Wake up too early and wait for hours on freezing platforms, or
- Sleep through a sudden recovery and miss their train or connecting transfer.

FogWatch fixes this with a deterministic, checkpoint-based model: **only crossing a real upstream station triggers your wake-up alert.**

---

## Core Features

### 1. Live Boarding Watch (`/app`)
- **Real-Time Train & Route Parsing:** Enter any 5-digit Indian Railways train number and boarding station. FogWatch fetches live position, delay, and the train's actual station-by-station `route` from **RailRadar v1** (no hardcoded routes required).
- **Suppresses Creeping ETAs:** As long as the train is upstream of your computed **Trigger Station**, your status stays **Safe to Sleep**.
- **Dynamic Lead Time:** Computes `Total Lead Time = Road Commute Time (via Amazon Location Service) + Station Buffer` and maps it to an upstream physical station checkpoint along the live route.
- **Quota-Safe Polling:** Active watches poll every **3 minutes** with a **15-second client-side cooldown** and in-flight request guards to protect free-tier API quotas.
- **Screen Wake Lock & Looping Voice Alarm:** Keeps the device awake while watching and fires a continuous looping `speechSynthesis` voice alarm (with Indian Railways pronunciation normalization and an **"I'm Awake — Dismiss Alarm"** control) the moment the train crosses the Trigger Station.

### 2. Connection Watch (Two-Leg Transfer Monitor)
- Tracks two-leg transfers, including the built-in **Hijli (`HIJ`) → Bilaspur (`BSP`) → Nagpur (`NGP`)** corridor:
  - **Leg 1:** `18478` Kalinga Utkal Express (`HIJ` → `BSP`)
  - **Leg 2:** `18239` Shivnath Express (`BSP` → `NGP`)
- Compares **`Leg 1 Predicted Arrival + Transfer Buffer <= Leg 2 Departure`**:
  - **Safe Connection** with spare minutes when margin holds and telemetry is fresh.
  - **Signal Delayed (>45m)** when upstream telemetry goes stale—never pretending a connection is safe on outdated data.
  - **Connection at Risk / Missed Connection** with ranked viable fallback trains from Bilaspur to Nagpur (`12810`, `12130`, `12834`, `12860`) when the buffer breaks.

### 3. 4-Tier Live Railway Provider Fallback Chain (`backend/providers.py`)
FogWatch never crashes if an upstream rail feed rate-limits or drops out. Every status request follows a strict 4-tier fallback chain:
1. **RailRadar v1 (`LIVE_API`)** — Primary live feed (`RAILRADAR_API_KEY`), returning real-time location, delay, and full route stops.
2. **IndianRailAPI (`LIVE_API`)** — Secondary live provider (`INDIANRAILAPI_KEY`).
3. **DynamoDB Last-Known-Good Cache (`CACHED` ≤ 45m / `STALE` > 45m)** — Preserves recent telemetry with honest staleness badges.
4. **Deterministic Simulator (`SIMULATED`)** — Guaranteed fallback for offline or quota-exhausted states.

### 4. Interactive Judges' Demo (`/demo`) & How to Use (`/how-to-use`)
- **`/demo` (100% Local Simulation, 0 API Quota Used):** Reproducible one-click edge-case scenarios for Boarding Watch (*Creeping Fog*, *Heavy Road Traffic +40m*, *Hit Trigger Station*, *Stale Feed >45m*) and Connection Watch (*Safe*, *At Risk*, *Missed Connection*).
- **`/how-to-use`:** Side-by-side walkthrough of the live production workflow and the interactive demo.

---

## Architecture (AWS `ap-southeast-2`)

```text
┌──────────────────────┐     PKCE OAuth     ┌──────────────────────┐
│    React + Vite      │ ◀────────────────▶ │   Amazon Cognito     │
│    (AWS Amplify)     │                    │     (User Pool)      │
└──────────┬───────────┘                    └──────────────────────┘
           │
           ├── Live Weather ──────────────▶ Open-Meteo Weather API
           ├── Live Road Commute ─────────▶ Amazon Location Service
           │
           │ HTTPS (REST)
           ▼
┌──────────────────────┐                    ┌──────────────────────┐
│  Amazon API Gateway  │ ─────────────────▶ │     AWS Lambda       │
│     (HTTP API)       │                    │  (Python 3.12 / SAM) │
└──────────────────────┘                    └───────┬──────┬───────┘
                                                    │      │
                ┌───────────────────────────────────┘      │
                ▼                                          ▼
┌──────────────────────────────┐            ┌──────────────────────┐
│  4-Tier Rail Provider Chain  │            │   Amazon DynamoDB    │
│  1. RailRadar v1 (Live)      │            │  (fogwatch-trips)    │
│  2. IndianRailAPI (Backup)   │            └──────────────────────┘
│  3. DynamoDB Cache (<=45m)   │                       │
│  4. Deterministic Simulator  │                       ▼
└──────────────────────────────┘            ┌──────────────────────┐
                                            │     Amazon SNS       │
                                            │   (Email Alerts)     │
                                            └──────────────────────┘
```

*(Note: `ScheduledWatchCheck` on Amazon EventBridge (`rate(5 minutes)`) is defined in `infra/template.yaml` and set to `Enabled: false` by default to prevent background polling from exhausting free-tier RailRadar quotas.)*

### Live vs. Simulated Data Transparency
| Component | Status | Source |
| :--- | :--- | :--- |
| Frontend Hosting & Auth | **LIVE** | AWS Amplify + Amazon Cognito (PKCE OAuth) |
| Cloud Backend & State | **LIVE** | AWS Lambda, HTTP API Gateway, DynamoDB (`fogwatch-trips`), CloudWatch (`ap-southeast-2`) |
| Live Train Status & Routes | **LIVE** | RailRadar v1 API (`/v1/trains/{number}/live`) with 4-tier fallback |
| Road Commute Estimation | **LIVE** | Amazon Location Service |
| Email Alerting | **LIVE** | Amazon SNS topic with confirmed email subscription |
| Station Weather & Visibility | **LIVE** | Open-Meteo API |
| Judges' Demo (`/demo`) | **SIMULATED** | Deterministic local scenario controls (0 live API calls) |

---

## Project Structure

```text
FogWatch/
├── backend/
│   ├── engine.py                # Deterministic checkpoint & connection evaluation logic
│   ├── providers.py             # 4-tier live railway API chain + RailRadar v1 route parser
│   ├── handler.py               # AWS Lambda HTTP API handler + SNS notification logic
│   ├── data/
│   │   └── corridors.json       # Preset fallback corridors
│   └── tests/
│       ├── test_engine.py       # Core checkpoint & connection unit tests
│       └── test_providers.py    # 4-tier fallback & RailRadar v1 route parsing tests (32/32 passing)
├── frontend/
│   ├── src/
│   │   ├── api.js               # API Gateway client with normalized VITE_API_URL handling
│   │   ├── components/          # AppWorkspace (live /app), Navbar, BoardingWatch, ConnectionWatch, etc.
│   │   ├── views/               # LandingView, DemoView, HowToUseView
│   │   ├── utils/               # speech.js, statusLabels.js, weather.js
│   │   └── data/                # corridors.json
│   └── .env.local               # Local environment config (gitignored)
├── infra/
│   ├── template.yaml            # AWS SAM template (stack: fogwatch-mvp, ap-southeast-2)
│   └── samconfig.toml           # Saved deployment configuration
└── .gitignore
```

---

## Local Development & Deployment

### Prerequisites
- Node.js 18+ and npm
- Python 3.12+
- AWS CLI & AWS SAM CLI

### 1. Run Backend Tests (32/32 Passing)
```bash
python3 -m venv .venv
.venv/bin/pip install pytest
.venv/bin/pytest -v
```

### 2. Deploy the AWS Backend (`ap-southeast-2`)
```bash
cd infra
sam build && sam deploy
```
Set your live rail API key in **AWS Lambda → Configuration → Environment variables**:
- `RAILRADAR_API_KEY`: Your RailRadar v1 API key (stored server-side only; never exposed to the frontend).
- `INDIANRAILAPI_KEY` *(optional)*: Secondary live provider key.

### 3. Run the Frontend Locally
Create `frontend/.env.local` (no trailing slash):
```env
VITE_API_URL=https://<your-api-id>.execute-api.ap-southeast-2.amazonaws.com
```
Start the dev server or build for production:
```bash
cd frontend
npm install
npm run dev      # Local dev server
npm run build    # Production build
```

---

## Status Mapping (Human-Friendly Labels)

| Backend Enum | UI Display Label |
| :--- | :--- |
| `SLEEP_PROTECTED` | **Safe to Sleep** |
| `LEAVE_NOW` | **Leave Now** |
| `AT_RISK` | **Connection at Risk** |
| `LOW_STALE` | **Signal Delayed (>45m)** |

---

## Honest Limitations
- **Free-Tier Rail API Quota:** Live tracking currently runs on RailRadar's free tier (500 requests/month, 30 requests/minute). Active watches poll every 3 minutes and background EventBridge polling is disabled by default to conserve quota; if quota is exhausted, FogWatch transparently falls back to cached or simulated data and displays the active data source badge.
- **Browser Audio & Wake Lock:** Continuous looping voice alarms rely on an open browser tab with Screen Wake Lock enabled; native mobile push/alarm integration is a planned post-hackathon upgrade.

---

## License
Built for **AWS Winter Hacks**.