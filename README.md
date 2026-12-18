# FogWatch

AWS serverless winter-fog train guardian (Winter Hacks, region `ap-southeast-2`).

Railway ETAs creep and lie during winter fog. FogWatch protects sleep and catches missed connections using physical upstream station checkpoints, dynamic road-traffic lead times, and telemetry staleness checks.

## Architecture

- `backend/engine.py`: Pure Python deterministic decision engine (zero AWS imports).
- `backend/data/corridors.json`: Ordered `SIMULATED` stop corridors (`12860` Howrah-Kharagpur-Hijli, `12310` Delhi Dense Fog Corridor) and Leg 2 fallback trains.
- `backend/handler.py`: Python 3.12 AWS Lambda handler for `POST /trips`, `GET /trips/{tripId}`, `POST /trips/{tripId}/tick`, and EventBridge scheduled checks, with SNS alert deduplication (`alert_sent`).
- `infra/template.yaml`: AWS SAM template for `ap-southeast-2` (DynamoDB `fogwatch-trips`, SNS topic, HTTP API Gateway, Python 3.12 Lambda, EventBridge schedule, least-privilege IAM).
- `frontend/`: React + Vite + Tailwind dark-mode dashboard with Boarding Watch ("Wake Me") and Connection Watch ("Leg 1 -> Leg 2"), plus a local mock fallback when `VITE_API_URL` is unset.

## Local Run

### 1. Run Backend Unit Tests

```bash
python3 -m pip install -r backend/requirements-dev.txt
python3 -m pytest backend/tests/test_engine.py -v
```

### 2. Run Frontend Dashboard (Works Immediately Without AWS)

```bash
cd frontend
npm install
npm run dev
```

Without `VITE_API_URL`, the UI automatically runs against the deterministic local mock fallback engine. To connect to your deployed AWS HTTP API:

```bash
VITE_API_URL=https://<api-id>.execute-api.ap-southeast-2.amazonaws.com npm run dev
```

## AWS Deploy (SAM - `ap-southeast-2`)

```bash
cd infra
sam build
sam deploy --guided --region ap-southeast-2 --stack-name fogwatch-mvp
```

Optional parameter `AlertEmail` subscribes an email address to the `fogwatch-alerts` SNS topic.

## Honesty & Scope Notes

- All train positions, delays, update ages, and fallback schedules are explicitly labeled `SIMULATED` in the data, API payloads, and UI.
- If the latest telemetry update is older than 45 minutes (`last_update_age_min > 45`), confidence drops to `LOW_STALE` and FogWatch applies conservative safety rules (`LEAVE_NOW` within lead window for Boarding Watch; `WATCH` for Connection Watch).
- Strict hackathon MVP scope: no user login/Cognito, no payment gateways, and no multi-role dashboards.
