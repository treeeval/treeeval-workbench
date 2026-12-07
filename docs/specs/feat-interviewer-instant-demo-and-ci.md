# Feature Spec: Zero-Docker Interviewer Instant Demo Mode & Clean-Room CI

## 1. Goal & Non-Goals
- **Goal**: Allow technical reviewers and interviewers on a blank machine (Node.js 20+, zero Docker/Postgres/ClickHouse, zero `npm install`) to start `treeeval-workbench` in under 30 seconds via `npm run demo` (`node apps/gateway/src/server.js --demo`), interactively experience Dataset Management, Trajectory Hard Rules & Judge Calibration, and Four-Ledger Release-Gate Interception backed by real sanitized Kimi 8-task traces, and enforce continuous clean-room + dual-language SDK verification on GitHub Actions (`.github/workflows/ci.yml`).
- **Non-Goals**: Modifying upstream `langfuse/langfuse:4.79.0` container behavior, adding external npm dependencies to `apps/gateway`, or replacing the production Docker Compose deployment (`./scripts/up.sh`).

## 2. Architecture & Data Flow
1. **CLI & Config Entry (`--demo` / `DEMO_MODE=1`)**:
   - `apps/gateway/src/server.js` detects `--demo` (or `DEMO_MODE=1`) and boots an in-process simulated Langfuse v4 upstream (`apps/gateway/src/demo/demo-upstream.js`) bound to `127.0.0.1:0` (ephemeral loopback port, zero hardcoded port collisions) before starting `createGateway({ demoMode: true, upstreamUrl })` on `PORT` (default `4180`).
   - Root `package.json` exposes zero-dependency scripts: `npm run demo`, `npm test`, and `npm run test:sdk-smoke`.
2. **In-Memory Real-Replay Store (`apps/gateway/src/demo/demo-store.js`)**:
   - Pre-hydrates two projects under organization `zhiwei-org`:
     - `DeepSeek-Harness·真实Agent评测` (`id: "dsh-kimi-demo"`): Loaded directly from `scripts/fixtures/dsh-kimi-real-snapshot-2026-12-06.json` (8 benchmark items, 18 real traces, 215 observations, 80 scores, `dsh-kimi-v1-baseline` vs `dsh-kimi-v2-disciplined` dual experiments, and P0 security review queue containing `B2` `67081a5f412e45378c30bb60c3f0fd5e`).
     - `tree_eval-demo` (`id: "zhiwei-demo"`): Hydrated from `apps/gateway/src/data/dataset-agent.csv`, `dataset-qa.csv`, and `evaluators.json`.
   - Implements NextAuth session/CSRF endpoints (auto-authenticated in `--demo` mode so reviewers never hit a login wall, while preserving full cookie login for SDK tests), tRPC project/API-key endpoints, OTLP v1 JSON trace ingestion (`POST /api/public/otel/v1/traces`), and Langfuse v2/v3 Public APIs (`datasets`, `dataset-items`, `observations`, `scores`, `experiments`, `models`, `score-configs`, `annotation-queues`, `prompts`).
3. **Interactive Zero-Docker Views (`apps/gateway/src/demo/demo-pages.js` + `/workbench/static/demo-client.js`)**:
   - Shares the 14-item 220px unified sidebar and strict CSP-compliant external module scripts so all 14 navigation routes (`/project/:id/datasets`, `/traces`, `/experiments`, `/evals`, `/annotation-queues`, `/scores`, `/prompts`, `/playground`, `/sessions`, `/settings`, and `/workbench/*`) return `200 OK` with zero console errors.

## 3. Acceptance Gates
- `npm test`: All existing 41 gateway unit/integration tests + new `demo-mode.test.js` integration suite pass with zero Docker running.
- `npm run test:sdk-smoke`: Boots `--demo` on an ephemeral port, probes all core HTTP routes (`200 OK`), and passes `examples/agent-onboarding/verify-onboarding.mjs` (both Node.js and Python 3.10+ OTel v4 SDKs).
- `node scripts/verify-clean-room.mjs`: Passes with 0 secrets, 0 `/Users/...` paths, and 0 unignored media/binary artifacts.
