# FogWatch

**Sleep through the fog creep. Leave on the checkpoint.**

FogWatch replaces noisy, creeping Indian Railways winter-fog ETAs with **physical upstream station checkpoints**, **dynamic road + station buffer lead times**, and **honest staleness checks**—built on AWS (`ap-southeast-2`).

---

## The Problem

During winter fog on major Indian Railways corridors (especially Northern and Eastern routes), trains experience cascading speed restrictions and signal delays. Standard ETA displays often creep forward 15–30 minutes at a time, causing passengers to either:
- Wake up too early and wait for hours on freezing platforms, or
- Sleep through a sudden recovery and miss their train or connecting transfer.

FogWatch fixes this with a deterministic, checkpoint-based model: **only crossing a real upstream station triggers your wake-up alert.**

---

## Core Features

### 1. Boarding Watch (Physical Checkpoint Model)
- **Suppresses creeping ETAs:** As long as the train is upstream of your computed **Trigger Station**, your status stays **Safe to Sleep**.
- **Dynamic Lead Time:** Calculates `Total Lead Time = Commute Travel Time + Station Buffer` and maps it to an upstream physical station checkpoint along the corridor.
- **Deterministic Transitions:** Triggers **Leave Now** once the train reaches or passes the trigger checkpoint.

### 2. Connection Watch (Two-Leg Transfer Monitor)
- Track real two-leg transfers with the built-in **Hijli (`HIJ`) → Bilaspur (`BSP`) → Nagpur (`NGP`)** preset:
  - **Leg 1:** `18478` Kalinga Utkal Express (`HIJ` → `BSP`)
  - **Leg 2:** `18239` Shivnath Express (`BSP` → `NGP`)
- Compares **`Leg 1 Predicted Arrival + Transfer Buffer <= Leg 2 Departure`**:
  - **Safe Connection** with spare minutes when margin holds and telemetry is fresh.
  - **Signal Delayed (>45m)** when upstream location updates go stale—never pretending a connection is safe on outdated data.
  - **Connection at Risk** with ranked viable fallback trains from Bilaspur to Nagpur (`12810`, `12130`, `12834`, `12860`) when the buffer breaks.

### 3. Multi-Channel Alerting
- **Amazon SNS Email Alerts:** Publishes once on the first transition into **Leave Now** or **Connection at Risk** (deduplicated per trip state so your inbox isn't spammed).
- **Browser Voice Alerts (`speechSynthesis`):** Reads alerts aloud with custom Indian Railways pronunciation normalization (`FogWatch` → `"Fog Watch"`, `Jn` → `"Junction"`, and 5-digit train numbers spoken digit-by-digit such as `12860` → `"1 2 8 6 0"`).

### 4. Dedicated "How to Use" Guide
- Side-by-side layout contrasting the **Ideal Production Flow** (scaled vision with optional location-based commute estimation) with a step-by-step walkthrough of the **Live Demo**.

---

## Architecture (AWS `ap-southeast-2`)

    ┌──────────────────┐     HTTPS (REST)     ┌──────────────────────┐
    │  React + Vite    │ ───────────────────▶ │  Amazon API Gateway  │
    │  (AWS Amplify)   │                      │     (HTTP API)       │
    └──────────────────┘                      └──────────┬───────────┘
            │                                            │
            │ Live Weather                               ▼
            ▼                                 ┌──────────────────────┐
    ┌──────────────────┐                      │     AWS Lambda       │
    │   Open-Meteo     │                      │  (Python 3.12 / SAM) │
    │   Weather API    │                      └───────┬──────┬───────┘
    └──────────────────┘                              │      │
                                        Read / Write  │      │ Alert on
                                                      ▼      ▼ transition
                                           ┌──────────────┐ ┌──────────────┐
                                           │   Amazon     │ │  Amazon SNS  │
                                           │   DynamoDB   │ │ (Email Topic)│
                                           │fogwatch-trips│ └──────────────┘
                                           └──────────────┘
                                                      ▲
                                                      │ Periodic Tick
                                           ┌──────────┴───────────┐
                                           │  Amazon EventBridge  │
                                           │      Scheduler       │
                                           └──────────────────────┘

### Live vs. Simulated Data Transparency
| Component | Status | Source |
| :--- | :--- | :--- |
| Cloud Backend & Persistence | **LIVE** | AWS Lambda, HTTP API Gateway, DynamoDB (`fogwatch-trips`) in `ap-southeast-2` |
| Email Alerting | **LIVE** | Amazon SNS topic with confirmed email subscription |
| Station Weather & Visibility | **LIVE** | Open-Meteo API (`HIJ` / `KGP`, `BSP`, `NGP`) |
| Train Positions & Fog Creep | **SIMULATED** | Deterministic scenario simulator & manual tick controls |

---

## Project Structure

    FogWatch/
    ├── backend/
    │   ├── engine.py              # Deterministic checkpoint & connection evaluation logic
    │   ├── handler.py             # AWS Lambda HTTP API handler + SNS notification logic
    │   └── tests/
    │       └── test_engine.py     # Unit tests (16/16 passing)
    ├── frontend/
    │   ├── src/
    │   │   ├── api.js             # API Gateway client with normalized VITE_API_URL handling
    │   │   ├── components/        # Navbar, AlertChannelCard, BoardingWatch, ConnectionWatch, etc.
    │   │   ├── views/             # LandingView, DemoView, HowToUseView
    │   │   ├── utils/             # speech.js, statusLabels.js, weather.js
    │   │   └── data/              # corridors.json
    │   └── .env.local             # Local environment config (gitignored)
    ├── infra/
    │   ├── template.yaml          # AWS SAM template (stack: fogwatch-mvp)
    │   └── samconfig.toml         # Saved deployment configuration
    └── .gitignore

---

## Local Development Setup

### Prerequisites
- Node.js 18+ and npm
- Python 3.12+
- AWS CLI & AWS SAM CLI (for backend deployment)

### 1. Run Backend Tests

    python3 -m venv .venv
    .venv/bin/pip install pytest
    .venv/bin/pytest backend/tests/test_engine.py -v

### 2. Deploy the AWS Backend (`ap-southeast-2`)

    cd infra
    sam build
    sam deploy --guided --region ap-southeast-2 --stack-name fogwatch-mvp

Confirm the **Amazon SNS** subscription email sent to the `AlertEmail` you provided during deployment, and copy the `ApiUrl` from the stack outputs.

### 3. Run the Frontend Locally
Create `frontend/.env.local` (no trailing slash):

    VITE_API_URL=https://<your-api-id>.execute-api.ap-southeast-2.amazonaws.com

Start the dev server:

    cd frontend
    npm install
    npm run dev

### 4. Production Build

    cd frontend
    npm run build

---

## Status Mapping (Human-Friendly Labels)

Backend evaluation enums are preserved internally in Python and DynamoDB, and mapped to clear passenger-facing labels in the UI:

| Backend Enum | UI Display Label |
| :--- | :--- |
| `SLEEP_PROTECTED` | **Safe to Sleep** |
| `LEAVE_NOW` | **Leave Now** |
| `AT_RISK` | **Connection at Risk** |
| `LOW_STALE` | **Signal Delayed (>45m)** |

---

## What FogWatch Is Not (Yet)
- Not connected to a live official Indian Railways/NTES feed (train positions and fog-creep ticks are deterministically simulated for reproducible testing).
- User authentication (AWS Cognito), expanded corridor catalogs, and automated commute estimation (Amazon Location Service) are planned roadmap upgrades beyond this MVP.

---

## License
Built for **AWS Winter Hacks**.