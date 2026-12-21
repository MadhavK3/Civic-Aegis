# CIVIC-AEGIS - Distributed IoT Electrocution & Structural Tilt Monitoring Network

<p align="left"><a href="https://www.espressif.com/"><img src="https://img.shields.io/badge/ESP32-E7352C?style=for-the-badge&logo=espressif&logoColor=white" alt="ESP32" /></a> <a href="https://mqtt.org/"><img src="https://img.shields.io/badge/MQTT-660099?style=for-the-badge&logo=eclipse-mosquitto&logoColor=white" alt="MQTT" /></a> <a href="https://www.python.org/"><img src="https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python" /></a> <a href="https://fastapi.tiangolo.com/"><img src="https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI" /></a> <a href="https://vite.dev/"><img src="https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite" /></a> <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React" /></a> <a href="https://tailwindcss.com/"><img src="https://img.shields.io/badge/Tailwind_CSS-38B2AC?style=for-the-badge&logo=tailwind-css&logoColor=white" alt="Tailwind CSS" /></a> <a href="https://www.postgresql.org/"><img src="https://img.shields.io/badge/PostgreSQL-316192?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL" /></a></p>


> **Live Interactive Demo (Simulated Preview):** [Civic-Aegis - In-Browser Mesh Simulation](https://om29dev.github.io/Civic-Aegis/)  
> **Note:** This hosted demo runs entirely in your browser on simulated telemetry (fork `om29dev/Civic-Aegis`, `simulation` branch). It is a preview of the dashboard, not live hardware or a real backend/database.

---

## Overview

**CIVIC-AEGIS** watches utility poles for electrocution and collapse hazards. ESP32 sensor nodes report over a `painlessMesh` radio network to a gateway, which hands the readings to a local server over USB serial. Readings can also arrive over MQTT. Everything runs on your own machine; only the map tiles come from the internet.

- **Electrified water:** combines leaking voltage with standing water depth (`HC-SR04`).
- **Leaning poles:** two separate readings, a tilt switch (tilted or not) and a measured angle in degrees from the motion sensor. Either one can raise the alarm.
- **Power quality:** voltage, current, power, energy, frequency and power factor from a `PZEM-004T`.
- **Anomaly scoring:** EWMA, CUSUM and an `IsolationForest` per node.
- **Water level forecast (FloodCast):** 5, 10 and 15 minutes ahead, using an XGBoost model trained on NYC FloodNet/FloodSense (`DOI: 10.5281/zenodo.7245376`, CC BY 4.0). See [the forecasting notes](backend/app/forecasting/README.md).

---

## Screenshots

| Dashboard | Live map |
| :---: | :---: |
| ![Dashboard with live telemetry and six monitored nodes](docs/screenshots/dashboard.webp) | ![Full live map with satellite imagery, mesh links and node telemetry](docs/screenshots/map-satellite.webp) |
| **Alerts** | **3D pole inspection** |
| ![Alerts and hazards with the assign, track and resolve workflow](docs/screenshots/alerts.webp) | ![3D inspection view of a pole with its sensor modules](docs/screenshots/inspection-detail.webp) |
| **Fleet nodes** | **Node comparison** |
| ![Fleet nodes with each sensor's status](docs/screenshots/fleet.webp) | ![Side-by-side node telemetry comparison and trends](docs/screenshots/node-comparison-trends.webp) |
| **Telemetry history** | **Reports** |
| ![Telemetry history with search, sort and date range](docs/screenshots/history.webp) | ![Fleet safety report with alert summaries and sensor statistics](docs/screenshots/reports-summary.webp) |
| **Site setup: mesh layout** | **Settings** |
| ![Nodes placed in a mesh layout in Site Setup](docs/screenshots/site-setup.webp) | ![Alert call list and contacts settings](docs/screenshots/settings.webp) |

### Analytics overview

![Battery, voltage, anomaly and system-health analytics](docs/screenshots/analytics-trends.webp)

### More views

| Dashboard live map | Satellite node detail |
| :---: | :---: |
| ![Dashboard live sensor map and recent alerts](docs/screenshots/dashboard-live-map.webp) | ![Satellite map with node details and coverage](docs/screenshots/map-satellite-nodes.webp) |
| **Map coverage** | **Mesh topology** |
| ![Live map coverage view with node clusters](docs/screenshots/map-coverage.webp) | ![3D mesh topology with node links](docs/screenshots/mesh-topology.webp) |
| **3D pole view** | **Hazard alert** |
| ![3D pole inspection view](docs/screenshots/inspection-3d.webp) | ![Structural tilt hazard alarm dialog](docs/screenshots/hazard-alert.webp) |
| **Alert dispatch** | **Assistant settings** |
| ![Alert detail and dispatch workflow](docs/screenshots/alert-dispatch.webp) | ![Assistant provider and response team settings](docs/screenshots/settings-assistant.webp) |
| **Account settings** | |
| ![Account, active sessions and user list settings](docs/screenshots/settings-account.webp) | |

To regenerate browser-test captures, run `npm run screenshots` in `frontend/` (needs PostgreSQL; it uses ports 8010 and 5198, so a running dev stack is left alone). The archive captures shown here were selected and converted separately.

---

## Using the dashboard

| Page | What it does |
| :--- | :--- |
| **Dashboard** | Alerts, live map, selected node, water forecast, analytics, recent alerts, sensor health |
| **Settings > Site setup** | Say how many devices you have, place them on the map and edit them |
| **Full map** | Opened from the dashboard map. Fills the window with every node and its link to the gateway; clicking a node opens its 3D view. It opens at your current location until nodes are placed |
| **Fleet** | One card per node with its sensors and state |
| **Compare** | Two nodes side by side |
| **Alerts** | Assign, track and resolve incidents |
| **History** and **Reports** | Past readings, statistics and CSV export |
| **Settings** | Data stream, serial, MQTT, database, AI, site setup, and water warning limits per node or for all nodes |

### Setting up a site

1. Open **Settings**, then **Open site setup**, and press **Add node**, or choose **Add several** and enter how many devices go into an existing or a new network. You can add more at any time; nodes already set up are not changed. The first node of a network is its gateway. A node's radio reaches 170 m, so the map links nodes hop by hop and lists any that are out of reach.
2. The new node is selected for you. Click the map to place it, and drag a marker to adjust it. The crosshair button on any map goes to your current location.
3. Edit a node's number, name, role, network, fitted sensors, board and coverage radius. Numbers are unique. Changing a number keeps the node's history.
4. Real boards appear under detected devices when they first report. Assign each one to its marker. A board that is not placed yet is still analysed and still raises alarms.
5. Give each network gateway its serial port. You can also export the layout to a file and import it again.

### The assistant

The assistant is a panel docked beside the page. It runs on an [Amazon Bedrock](https://aws.amazon.com/bedrock/) model behind a guardrail and can read the site layout, live and past readings, statistics, alerts, forecasts, water limits and system health. The model receives placeholders in place of node names, places and people, and never sees passwords. It can suggest assigning or resolving an alert or changing a water limit, and nothing changes until you press **Confirm**. Without Bedrock it says so and answers from fixed safety rules.

---

## Architecture

```mermaid
flowchart LR
    NODES["Sensor nodes<br/>painlessMesh"] --> GW["One gateway per network"]
    GW -->|"USB serial"| IN["Normalizer"]
    BROKER["MQTT broker"] --> IN
    IN --> AN["Kalman filter,<br/>anomaly detection,<br/>hazard fusion"]
    AN --> DB[("PostgreSQL<br/>(Telemetry, Nodes, Sessions, Settings)")]
    AN --> REDIS[("Redis<br/>(Cache, Rate Limit, WS Pub/Sub)")]
    REDIS <--> WS["WebSocket & REST API<br/>(Scaled Replicas)"]
    DB --> WS
    WS --> LB["Nginx Load Balancer<br/>(least_conn)"]
    LB --> UI["React dashboard"]
    WS --> AI["Assistant and Bedrock"]
```

Only one data stream is active at a time, **Serial** or **MQTT**, chosen in Settings. Only the active stream is analysed, stored, alarmed and shown. See [ARCHITECTURE.md](ARCHITECTURE.md) for details.

---

## Installation

### Prerequisites

| Requirement | Version | Note |
| :--- | :--- | :--- |
| **Python** | 3.10+ | CI uses 3.12 |
| **Node.js** | 22.22+ or 24.15+ | CI uses 24 |
| **PostgreSQL** | 14+ | Readings, alerts, site layout, sessions and settings |
| **Redis** | 7+ | Optional in local dev (in-memory fallback); required for multi-replica WS Pub/Sub and distributed rate limiting |
| **AWS account** | | Sign-in (Cognito) and, optionally, the assistant (Bedrock) |

### Set up

With PostgreSQL running:

```powershell
git clone https://github.com/MadhavK3/Civic-Aegis.git
cd Civic-Aegis
.\scripts\setup-backend.ps1
.\scripts\setup-frontend.ps1
```

The backend script creates `backend/.venv`, copies `backend/.env.example` to `backend/.env` if you have none, and creates the database tables. Check the database password and port in `backend/.env`.

For the assistant, enable a model and create a guardrail in Amazon Bedrock, then set `AWS_REGION`, `BEDROCK_MODEL_ID` and `BEDROCK_GUARDRAIL_ID` in `backend/.env`. Every question is billed to the account.

### Optional dashboard settings

Copy `frontend/.env.example` to `frontend/.env.local`. All keys are optional.

| Key | Purpose |
| :--- | :--- |
| `VITE_API_URL` | Backend address. Blank means port 8000 on the machine serving the dashboard. |
| `VITE_OPERATOR_NAME` | Shown in the header and recorded on alerts you resolve |
| `VITE_TEAM_NAME`, `VITE_INSTITUTE_NAME` | Team card in the sidebar |

### Run

One command (checks PostgreSQL and `backend/.env`, then opens both servers):

```powershell
.\scripts\start-all.ps1
```

For production or load-balanced multi-replica deployment (Nginx + 2x FastAPI + PostgreSQL + Redis):

```powershell
docker compose up --build -d
```

Or in two terminals:

```powershell
.\scripts\start-backend.ps1
```

```powershell
.\scripts\start-frontend.ps1
```

| Service | Address |
| :--- | :--- |
| Dashboard | [http://localhost:5173](http://localhost:5173) |
| REST API | [http://127.0.0.1:8000](http://127.0.0.1:8000) |
| API reference | [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) |
| Live readings | `ws://127.0.0.1:8000/ws` |

---

## Tests

The app contains no simulator or sample data. Fake boards and a fake language model exist only in the tests.

```powershell
# Backend (needs PostgreSQL; uses its own civic_aegis_test database)
cd backend
pip install -r requirements-dev.txt
ruff check .
python -m pytest --cov

# Dashboard
cd frontend
npm run lint
npm run typecheck
npm run coverage
npm run build

# Browser tests (starts its own backend on port 8000 with a civic_aegis_e2e database)
npx playwright install chromium
npm run e2e
```

Stop the running backend before the browser tests, because they use port 8000.

The [CI workflow](.github/workflows/ci.yml) runs the backend tests with a coverage floor of 85%, the dashboard checks with a floor of 80%, the browser tests, and a compile of the firmware sketches.

---

## GitHub Pages Simulated Demo

The in-browser demo is hosted from the fork [`om29dev/Civic-Aegis`](https://github.com/om29dev/Civic-Aegis) at **https://om29dev.github.io/Civic-Aegis/** and deployed by GitHub Actions (`.github/workflows/deploy-pages.yml`) whenever the `simulation` branch is pushed. The simulation is a preview-only build: it runs no FastAPI backend and no PostgreSQL, and all telemetry, forecasts and alerts are generated in the browser.

- **DEMO PREVIEW bar**: When built with `VITE_SIMULATION_MODE=true`, a banner at the top labels the build as a simulated preview and provides a scenario selector, a running/paused status indicator, `Play Simulation` / `Pause Simulation`, and a reset control.
- **Scenarios**: `Normal Mesh Baseline`, `Monsoon Flood Surge`, `Voltage Leak & Electrocution Risk`, `Structural Tilt / Pole Collapse`, and `Compound Hazard Cascade` (flood, leak and tilt unfolding together).
- **Simulated backend**: The simulator answers the dashboard's API calls in the browser, including live readings, stored history, telemetry stats, flood forecasts and the assign / track / resolve alert workflow, so every page is populated without a server.
- **Local Preview**: Run `VITE_SIMULATION_MODE=true npm run build` inside `frontend/` to test the simulated build locally.

## Project structure

```
civic-aegis/
├── backend/            FastAPI service, see backend/README.md
├── frontend/           React dashboard, see frontend/README.md
├── firmware/           ESP32 sketches (read only for tools and agents)
├── shared/             Sample message that both test suites check against
├── scripts/            Setup, start and API documentation scripts
└── ARCHITECTURE.md     How the parts fit together
```

One limit of the current firmware: every sketch uses the same mesh name, so two networks within radio range of each other will join into one. The server drops the duplicate readings, but keeping networks truly separate needs a different mesh name flashed to each.

---

## Team - The Hustlers

- Madhav Khobare
- Om Rajendra Bharambe
- Sidhant Mattoo
- Atharva Lokhande
