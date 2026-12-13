# Project audit and to-do list

Audited 13 December 2026, on commit `9e6e3b9` plus the uncommitted changes in the working tree.

## Update, 13 December 2026

Ticked items below are fixed in the working tree (not committed). Unticked items are still open. The text under "Where the project stands" describes the state before these fixes.

One voltage rule now applies to every pole (above 5 V is critical), whichever module measured it.

## Where the project stands

Type check, production build, 46 backend tests, 16 frontend tests and lint all pass (lint with warnings). The problems are in behaviour: two products are layered on top of each other, several safety paths do not work, and parts of the UI show numbers or claims that are not real.

**How this was checked:** code reading, plus every sidebar page screenshotted in headless Chrome at 1440 px (and one at 820 px). The run used simulated data with the database, serial and MQTT switched off.

**Not checked:** real hardware, pages filled from a real database, clicking through assign/resolve, AI chat replies, the 3D pole inspection view.

Priority: **P0** unsafe or misleading, **P1** visibly broken, **P2** quality and upkeep.

---

## 0. Decide these first

Much of the list depends on them.

- [x] **One name.** The UI says NIRIKSHA; the README, AI replies, firmware, MQTT topics and scripts say CIVIC-AEGIS. **Done:** CIVIC-AEGIS is the project, Niriksha the prototype.
- [x] **One dashboard.** The home page renders two complete dashboards, one above the other ([App.tsx](frontend/src/App.tsx)). Recommended: keep the new overview and move the useful custom cards into a separate page. **Done:** alerts on top; custom cards moved to their own page.
- [x] **Simulator: keep or remove.** The uncommitted simulator breaks rule 10 of [AGENTS.md](AGENTS.md). If you need it for demos, make it an explicit dev-only flag, keep it out of the database and show a permanent "SIMULATED" banner. Otherwise remove it. **Done:** removed from the application. Fake boards now exist only in the tests.
- [x] **Offline or online maps.** The project rules require air-gapped operation, but the maps load tiles from Esri, OpenStreetMap and OpenTopoMap. **Done:** online.
- [ ] **What each pole really has.** Firmware, backend, UI text and simulator disagree. Write one hardware table and derive everything from it.

## 1. Repository hygiene (do before fixing anything)

- [ ] **P0** Review and commit, or discard, the uncommitted work: the simulator, four new scripts, the deleted `manage.ps1`, edits to six files.
- [ ] **P0** `backend/.env.example` is not in git, because `.env.*` in [.gitignore](.gitignore) matches it. A fresh clone cannot follow the setup script. Add `!backend/.env.example`.
- [ ] **P1** README points to a `docs/` folder and screenshots that do not exist, to the deleted `manage.ps1`, to `/ws/telemetry` (the real path is `/ws`) and to `file:///d:/proj/...` links.

## 2. Safety and detection logic (P0)

- [x] **A silent pole clears its own emergency.** After 7 s without data the voltage alarm and siren stop ([useHazardDetection.ts](frontend/src/hooks/useHazardDetection.ts)). A pole that dies under water looks like a resolved hazard. Latch the alarm until acknowledged and raise a "node lost" alert. **Done:** the browser keeps the alarm until the pole reports safe for 30 s; acknowledging stops the siren. A page reload forgets it.
- [x] **Flooding never creates an alert.** [fusion_engine.py](backend/app/analytics/fusion_engine.py) raises only voltage and tilt alerts. Add water depth, rapid rise, forecast breach, node offline and ML anomaly. **Done:** high water raises a side warning. Rapid rise, forecast, node offline and ML anomaly still create no alert.
- [x] **Water thresholds are unset by default**, so no depth ever shows as critical. Require calibration on first run and show "not calibrated" until then. **Done:** 15 cm applies until calibrated.
- [ ] **No database means no alerts at all.** `record_alert_if_new` returns nothing, so nothing is broadcast or published. Raise and broadcast first, persist second.
- [ ] **The 5 V stray-voltage threshold cannot work with the current Pole 1 firmware.** `NOISE_CUTOFF 1100 × 0.1394` means it reports either 0 V or at least 153 V. Verify on hardware and recalibrate.
- [ ] **Failed sensors read as safe.** An ultrasonic timeout is sent as 0 cm and a failed PZEM read as 0 V. Send `null` so the UI shows "Not Connected".
- [ ] **Pole 3 tilt can read upright when fallen.** It recalibrates at every boot, so a reboot while tilted zeroes the tilt. `abs(az)` in [tilt_kinematics.py](backend/app/analytics/tilt_kinematics.py) also reads upside-down as 0°.
- [ ] **Tilt switch pins use plain `INPUT`**, so a broken wire floats. Check for an external pull resistor, otherwise use a pull-up.
- [ ] **Smoothing delays hazard decisions.** Alerts use Kalman-filtered values, so a voltage drop takes several samples to register. Evaluate hazards on raw values.
- [ ] **FloodCast is weak at warning.** Your own dashboard shows 40 of 100 crossings warned and 592 of 640 warnings false (92.5%) at 10 cm. Retune, retrain on local data, or label it experimental.

The firmware items need your explicit go-ahead, since AGENTS.md makes the sketches read-only.

## 3. Numbers and claims that are not real (P0)

- [x] Reports: "100% Ingestion Integrity", "PostgreSQL 16" and the "ISO/IEC 30141" line are hardcoded. **Done:** removed.
- [x] Reports: the compliance index shows 100% with no data and can never drop below 88% ([ReportsView.tsx](frontend/src/components/views/ReportsView.tsx)). **Done:** removed.
- [ ] With the database down, the UI still says "Live System", "All incidents have been resolved" and reports 100% compliance. Add a clear "database offline" state.
- [x] The emergency popup says "Automated grid lockout required". Nothing performs a lockout. **Done:** removed.
- [ ] The header shows a hardcoded user, "Sidhant Mattoo" ([tokens.ts](frontend/src/theme/tokens.ts)). There is no login.
- [ ] Current is shown in amperes under a field called `current_ma`. The PZEM sends amperes, the simulator sends milliamps, so the screen reads "430 A". Rename to `current_a` and fix the simulator.
- [ ] Coordinates and addresses are hardcoded in two places. Move pole metadata to the backend.

## 4. Broken UI and features (P1)

**Seen on screen**
- [x] The simulator sends about 230 V to the Pole 1 leakage probe, so a full-screen emergency popup covers every page in "Normal" mode. **Done:** normal mode reads 0 V.
- [ ] Alert counts disagree between the KPI card, bell badge, map chip and hazard banner. Use one source and label "live hazards" and "logged alerts" separately.
- [x] Three different maps, two of them drawn placeholders. Keep one. **Done:** one Leaflet map with real tiles.
- [x] Dashboard map: the legend covers the Pole 1 label.
- [x] Around 820 px wide, the header buttons overlap "Last Updated".
- [x] "Water Level Forecast" says there are no readings while live depth is showing (it needs readings in two 75 s buckets). Say "collecting data".

**Data correctness**
- [x] 6h and 24h charts show only about the last half hour: the request is capped at 2,000 rows across all poles ([App.tsx](frontend/src/App.tsx)). Downsample on the server. **Done:** server-side averaging over the whole range.
- [x] Node Comparison charts are nearly empty: readings are paired by exact timestamp, which two poles rarely share ([CompareDashboardView.tsx](frontend/src/components/views/CompareDashboardView.tsx)). Bucket by time.
- [x] Live charts share one 90-packet buffer, about 30 points per pole. Keep a buffer per pole.
- [ ] History search and sort apply only to the current page. Do them in SQL and add a date filter.
- [ ] Report alert counts ignore the selected time window and pole.
- [ ] CSV export from Reports silently stops at 2,000 rows.

**Settings page**
- [x] Saving MQTT sends the literal mask `********` as the password, and user `iot_user`.
- [ ] Saving database settings sends `postgres` as the password unless you retype it.
- [ ] Baud rate choice is ignored; 115200 is always sent.
- [ ] MQTT and Ollama settings are lost on restart, although Ollama says "saved".
- [ ] Threshold save reports success even when the server rejects it; invalid input silently clears the value.
- [ ] MQTT topic has three different defaults (`niriksha/...`, `civic-aegis/...`, `sensors/smartpole/#`).

## 5. Backend reliability (P1)

- [ ] **Memory grows without limit while the database is down** ([buffer.py](backend/app/db/buffer.py)). Cap the buffer.
- [ ] No reconnect if PostgreSQL is down at startup. Add a retry loop.
- [ ] A failed batch insert drops its records. Retry.
- [ ] `telemetry` and `flood_forecasts` grow forever. Add retention or downsampling, and stop storing `str(packet)` in `raw_payload`.
- [ ] A forecast row is written for every packet, inside the ingestion path. Write one per time bucket through the buffer.
- [x] Duplicate alerts are possible with serial and MQTT both active. Add a partial unique index. **Done:** only one stream is ingested.
- [ ] The TimescaleDB setup will probably fail if the extension is installed (primary key lacks `created_at`). Test or remove.
- [ ] `limit` parameters are unbounded.
- [ ] Ollama's 10 s timeout may be short on a CPU-only machine.

## 6. Security (P1; P0 before any non-local use)

- [ ] No authentication on anything.
- [ ] CORS allows every origin, so any web page open in your browser can call the API, including wiping data and changing database, MQTT and Ollama settings. Restrict origins and protect the destructive routes.
- [ ] The database settings route writes values into `.env` unescaped.
- [ ] The mesh password is hardcoded in all three sketches. Change it if the repository is public.
- [ ] AWS deployment (private VPN-only access, Cognito MFA, phone-call alerts, Bedrock with redaction). Plan and decisions: [docs/AWS_INTEGRATION_PLAN.md](docs/AWS_INTEGRATION_PLAN.md).

## 7. Frontend structure and design (P2)

- [ ] Pick one styling approach. There are about 1,200 inline `style={{}}` blocks plus several CSS files; AGENTS.md describes Tailwind, which is not installed.
- [ ] Build shared card, button, badge and table components and use them on every page, so the old and new designs stop differing.
- [ ] One API client with a configurable base URL, replacing the many hardcoded `127.0.0.1:8000` strings.
- [ ] Add URL routing so refresh, back button and links work.
- [ ] Drive poles from one list. `1 | 2 | 3` is hardcoded across frontend and backend, against the scaling rule.
- [ ] Merge the two AI chat UIs (drawer and full page).
- [ ] Delete unused files: `TelemetryChartsGrid.tsx`, `HazardBanners.tsx`, `MapLegend.tsx`, `App.css`.
- [ ] Split the 1.14 MB main bundle by page.
- [ ] Clear the lint warnings and the `any` types.
- [ ] Check accessibility: keyboard focus in popups, contrast, colour-only status.

## 8. Tests, CI and docs (P2)

- [ ] Add tests for the paths above: silent node during an alarm, flood alert, database outage, chart time ranges, settings save.
- [ ] Add one browser smoke test that opens every page and fails on console errors.
- [ ] Add a test that replays real firmware output through serial parsing to alert.
- [ ] One start command for backend, frontend and Ollama.
- [ ] Rewrite README and ARCHITECTURE.md once the decisions in section 0 are made.

---

## Suggested order

1. Section 0 decisions and section 1 cleanup.
2. Section 2 safety logic, with tests.
3. Section 3, remove anything not real.
4. One dashboard, one map, then the rest of section 4.
5. Sections 5 and 6.
6. Sections 7 and 8.
