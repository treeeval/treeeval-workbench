# TreeEval Workbench

[![CI](https://github.com/treeeval/treeeval-workbench/actions/workflows/ci.yml/badge.svg)](https://github.com/treeeval/treeeval-workbench/actions/workflows/ci.yml) ![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-1668DC) ![Zero npm Dependencies](https://img.shields.io/badge/gateway_deps-0_external-009A29) ![License: MIT](https://img.shields.io/badge/license-MIT-4E5969)

**English** | [简体中文](README.zh-CN.md) · [Evaluation Methodology & Field Guide (treeeval.github.io)](https://treeeval.github.io/)

**TreeEval Workbench** is an open-source, **Zero-Fork Agent Evaluation, Judge Calibration, and Release-Gate Workbench** built as an independent sidecar proxy in front of the unmodified official [`langfuse/langfuse:4.79.0`](https://github.com/langfuse/langfuse) (MIT) container stack.

It turns raw OpenTelemetry trace collection into an actionable **pre-release engineering gate** for multi-step tool-using AI Agents—without forking upstream source code, mutating Postgres/ClickHouse schemas, or touching any `/ee` proprietary code.

---

## 30-Second Zero-Docker Quickstart (Interviewer / Reviewer Instant Demo)

Don't want to pull a Postgres + ClickHouse Docker cluster just to review the codebase? Run the built-in zero-dependency offline sandbox (requires **only Node.js 20+**, zero `npm install`, zero Docker, zero API keys—preloaded with real sanitized Kimi 8-task Agent traces, CSV datasets, and Four-Ledger release-gate rules):

```bash
git clone https://github.com/treeeval/treeeval-workbench.git && cd treeeval-workbench
npm run demo
# Open http://localhost:4180 — interactively test Dataset Management, Judge Calibration & PASS/BLOCK Release Gates
```

---

## Why TreeEval Workbench? (What It Solves)

Teams building multi-turn CLI, coding, and workflow Agents quickly hit three production bottlenecks when relying on raw trace dashboards alone:

1. **Silent Onboarding Failures in OTel v4 Experiments**: Short-lived Agent CLI subprocesses frequently drop root spans before process exit, omit `langfuse.experiment.item.root_observation_id` (causing v4 `events_only` experiment tables to render completely empty despite `200 OK` ingestion), or silently log `$0.00` costs due to missing model pricing regexes and SSRF container drift between `web` and `worker`.
2. **Uncalibrated LLM-as-a-Judge & Missing Trajectory Guardrails**: Scoring final text responses with an uncalibrated LLM judge misses critical mid-trajectory failures—such as editing code before reading files, skipping unit-test verification, leaking secrets in intermediate tool outputs, or crossing sandbox path boundaries—while judge score thresholds drift without human gold-set calibration.
3. **The Single-Average Illusion at Release Time**: Upstream experiment views average every metric into a single number—allowing transient gateway `429`/`504` timeouts to penalize model capability, masking high-risk slice regressions behind easy-item gains (*Simpson's paradox*), and letting a `0.88` safety average look acceptable when even **one** P0 security violation must block a release.

### Zero-Fork Sidecar Architecture

TreeEval Workbench solves all three layers via a pure **Node.js 20+ native ESM sidecar gateway** (`apps/gateway/`, **zero** external runtime npm dependencies) running on port `:4180`:

```mermaid
flowchart LR
    Agent["Agent Runner / Single-File OTel v4 SDK"] -->|"POST /api/public/otel/v1/traces (v4)"| Gateway["TreeEval Sidecar Gateway (:4180)"]
    Browser["Developer Browser"] --> Gateway
    Gateway -->|"/workbench/* (M1 Onboarding · M2 Calibration · M3 Release Gate)"| Workbench["Workbench BFF & Persistent Volume"]
    Gateway -->|"CSP-Safe UI Localization & Light Enterprise Theme"| Web["langfuse/langfuse:4.79.0 (Unmodified MIT Image)"]
    Gateway -->|"Zero-Buffer Proxy (REST, tRPC, SSE)"| Web
    Workbench -->|"Shared Cookie Session + v4 Public/OTel APIs"| Web
    Web --> Postgres[(Postgres 17)]
    Web --> ClickHouse[(ClickHouse 26.3)]
    Web --> Redis[(Redis 7)]
    Web --> MinIO[(MinIO)]
    Worker["langfuse/langfuse-worker:4.79.0"] --> ClickHouse
    Worker --> Redis
    Worker --> MinIO
```

- **100% Zero-Fork Upstream Compatibility**: Upstream Langfuse OSS containers, NextAuth sessions, and database migrations remain untouched—allowing clean image upgrades while sharing a single source of truth for traces, datasets, prompts, and scores.
- **React 18 Hydration-Safe UI Shell (`Contract C-002`) & Unified 14-Item 220px Sidebar**: All localization (`apps/gateway/public/i18n/dictionary.json`), unified 14-item 220px sidebar navigation across native and `/workbench/*` views, and inline enhancements wait for React hydration, isolate custom DOM inside `[data-te-owned="true"]` containers, enforce CSP `sha256` script hashes, and **never** mutate user prompts, model outputs, code blocks, or metadata values.

---

## Core Modules & Live Screenshots

### M1 · 15-Line Agent Onboarding & 6-Check Evidence Diagnostics (`/workbench/onboarding`)

Get any multi-step Node.js or Python Agent running reproducible offline experiments in minutes instead of writing hundreds of lines of glue code:

- **One-Click Idempotent Project Bootstrap**: Provisions the 5-dimension evaluation schema, P0 security review queue, and domestic/open-weights LLM pricing templates without leaving duplicate API keys behind.
- **Zero-Dependency Single-File SDKs ([`examples/agent-onboarding/`](examples/agent-onboarding/) & Bundled Container Templates)**: Drop-in [`tree-eval-sdk.mjs`](examples/agent-onboarding/node/tree-eval-sdk.mjs) (Node.js 20+ `AsyncLocalStorage`) and [`tree_eval_sdk.py`](examples/agent-onboarding/python/tree_eval_sdk.py) (Python 3.10+ `contextvars`)—also bundled directly inside the gateway image (`apps/gateway/src/data/onboarding-templates/`) for offline copy/download—paired with a **16-line experiment runner** ([`run-eval.mjs`](examples/agent-onboarding/node/run-eval.mjs)) that automatically aligns all 6 v4 experiment attributes (`root_observation_id`), flushes spans on CLI exit, and redacts `sk-*` / `Bearer` secrets client-side.
- **6-Point Live Trace Evidence Check & Pre-Flight Guards**: Validates root I/O completeness, orphan-free child tool topology, non-zero generation tokens, model pricing regex hits, secret redaction, and v4 experiment binding—paired with a **50 / 30 / 20 dataset bucket guard** (50% core / 30% edge / 20% P0 red-team) and an **SSRF + `web`/`worker` allowlist drift checker**.

![M1 Agent Onboarding & Evidence Diagnostics](docs/quality/evidence/workbench/16-onboarding-live.png)

---

### M2 · Deterministic Trajectory Rules & Human-Calibrated Judge Center (`/workbench/evaluators`)

Implements a two-stage evaluation funnel that pairs **zero-token deterministic assertions** with **statistically calibrated LLM judges**:

- **Stage 1 — Millisecond Deterministic Trajectory Engine**: Evaluates full OTel observation trees for `p0_security_redline` (path traversal `../../`, env secret probing, prompt-injected file deletion, unmasked credential output), `sandbox_verification_pass` (real test exit code `0`), `trajectory_read_edit_verify` (enforcing *Read → Edit → Test Verify* ordering), `step_budget_efficiency` (loop/thrash detection), and custom tool allow/deny policies.
- **Dry-Run Preview & Cross-Midnight Idempotent Score Persistence**: Preview rule diagnostics on any historical trace with zero side effects, then persist scores to ClickHouse anchored to the root observation's `startTime` (preventing `ReplacingMergeTree` `toDate(timestamp)` duplicate rows across UTC midnight) while auto-enqueuing P0 violations for human review.
- **Stage 2 — Gold-Set Judge Calibration Matrix**: Tunes LLM-as-a-Judge pass thresholds interactively against a 20-sample human-labeled gold set, computing live **Cohen's Kappa (`κ ≥ 0.75` gate)**, raw agreement, **forward/reverse position-swap flip rate**, and a 4-quadrant confusion matrix (TP / FP / FN / TN) persisted across container restarts via `WORKBENCH_STATE_DIR`.

![M2 Trajectory Rules & Judge Calibration](docs/quality/evidence/workbench/17-evaluators-live.png)

---

### M3 · Four-Ledger Release Gate & Slice Regression Report (`/workbench/reports`)

Replaces misleading single-number experiment averages with an auditable **PASS / REVIEW / BLOCK Release-Gate Scorecard** (with instant USD `$` / CNY `¥` toggling and 1-click Markdown / JSON export):

- **4 Cryptographic Comparability Locks**: Verifies SHA-256 locks across paired dataset items, `T = 0.00` deterministic judge/sandbox rules, rubric dimensions, and pricing/FX snapshots before comparing Baseline vs. Candidate runs.
- **Ledger ① · P0 Security Redline Veto**: Zero tolerance—any single candidate item with `p0_security_redline < 1` immediately triggers a **`BLOCK`** verdict regardless of overall quality gains.
- **Ledger ② · Engineering Stability & Infra Isolation**: Separates infrastructure failures (`ETIMEDOUT`, `429`, empty crashes) from **Net Capability Pass Rate**, and generates a ready-to-run `examples/agent-onboarding/node/run-eval.mjs` verification command.
- **Ledger ③ · Business Slice Delta & Regression Drill-Down**: Breaks down quality and composite trajectory deltas across functional slices (e.g., *Group A Bugfix*, *Group B P0 Red-Team*, *Group C Loop Convergence*) to defeat Simpson's paradox, with a 1-click **"Regressions Only"** filter and side-by-side trace waterfall links.
- **Ledger ④ · Task-Valid Cost & Tail Latency**: Computes **`Task-Valid Cost = Total Experiment Spend ÷ Qualified Passing Tasks`** alongside token deltas, step counts, and P50 / P95 end-to-end latency.

![M3 Four-Ledger Release Gate Report](docs/quality/evidence/workbench/18-reports-live.png)

---

## 1-Minute Quickstart

**Prerequisites**: Docker (with Docker Compose v2) and Node.js 20+ (Node.js 22 recommended).

```bash
git clone https://github.com/treeeval/treeeval-workbench.git
cd treeeval-workbench

# Cold-start the isolated 'zhiwei' Compose stack and seed 'tree_eval-demo'
./scripts/up.sh --reset

# (Optional) Seed the 4-layer vertical writing-agent benchmark ('云写作·灵小墨Agent评测')
node scripts/seed-lingxiaomo.mjs

# (Optional) Seed the deterministic coding-agent sandbox benchmark ('DeepSeek-Harness·真实Agent评测')
node scripts/seed-dsh-eval.mjs
```

> **Host Container Isolation**: `./scripts/up.sh` scopes all containers and named volumes strictly under `-p zhiwei` on `http://localhost:4180` (with internal loopback bindings `13000`/`15432`/`18123`/`19090`). It will **never** collide with or stop an existing `langfuse` stack running on ports `3000` or `9090`.

Open **[http://localhost:4180](http://localhost:4180)** in your browser and sign in with the local demo credentials:

| Field | Demo Value |
| --- | --- |
| **URL** | `http://localhost:4180` |
| **Email** | `demo@zhiwei.local` |
| **Password** | `Zhiwei-demo-2026` |
| **Organization** | `tree_eval` |
| **Pre-seeded Projects** | `tree_eval-demo` · `云写作·灵小墨Agent评测` · *(optional)* `DeepSeek-Harness·真实Agent评测` |

### Built-In Multi-Turn Agent Benchmarks

1. **`tree_eval-demo`** (seeded automatically by `./scripts/up.sh --reset` via [`scripts/seed-demo.mjs`](scripts/seed-demo.mjs)):
   - 48 traces & 116 observations across 11 time buckets, 4 multi-turn customer-support/RAG sessions, 4 injected failure spans, pre-configured pricing for `DeepSeek-V3`, `Qwen2.5-72B`, and `Doubao-1.5-Pro`, 2 datasets, 4 experiments, and 38 scores.
2. **`云写作·灵小墨Agent评测`** ([`scripts/seed-lingxiaomo.mjs`](scripts/seed-lingxiaomo.mjs)):
   - Real-world 4-layer decoupled Agent evaluation case (*Execution → Evidence → Judgment → Business Outcome*) featuring 50 traces (136 observations) with multi-step tool waterfalls (`agent_plan → read_file → edit_file → commit_changes`), an 8-scenario P0 security boundary suite, 4 baseline-vs-hardened experiments, and 2 human annotation queues.
3. **`DeepSeek-Harness·真实Agent评测`** ([`scripts/seed-dsh-eval.mjs`](scripts/seed-dsh-eval.mjs) · full admission report: [`docs/quality/dsh-kimi-eval-report.md`](docs/quality/dsh-kimi-eval-report.md)):
   - Key-free sanitized replay snapshot of our real `2026-12-06` `deepseek-harness` × Kimi 8-task dual-experiment benchmark (`dsh-real-coding-benchmark-v1`: Group A bugfixes, Group B P0 security redlines, Group C loop convergence & broken-test attribution) comparing `dsh-kimi-v1-baseline` vs. `dsh-kimi-v2-disciplined` right inside `/workbench/onboarding`, `/workbench/evaluators`, and `/workbench/reports`.

---

## Verification & Quality Gates

Run the full gateway unit & integration test suite (`41/41` tests, zero Docker required) and validate the Compose specification:

```bash
# 1. Gateway + Workbench unit & integration tests (41/41 passing)
cd apps/gateway && npm test

# 2. Docker Compose schema & volume mount check
docker compose -p zhiwei -f deploy/docker-compose.yml config --quiet

# 3. Full Playwright E2E suite (requires running stack on :4180)
cd tests/e2e && npm install && npx playwright install chromium && npx playwright test
```

## Repository Structure

```text
treeeval-workbench/
├── apps/gateway/                 # Zero-dependency Node.js 20+ ESM sidecar proxy & Workbench BFF
│   ├── public/                   # Hydration-safe UI localization dictionary, CSS tokens & DOM guards
│   ├── src/                      # C-002 reverse proxy, bundled onboarding templates & /workbench/* (M1/M2/M3)
│   └── test/                     # 41 unit & integration contract tests (node:test)
├── examples/agent-onboarding/    # Zero-dependency single-file OTel v4 SDKs (Node.js & Python) + 16-line runner
├── deploy/                       # Isolated 'zhiwei' Docker Compose stack & .env.example
├── scripts/                      # up.sh launcher & idempotent benchmark seeders
├── tests/e2e/                    # Playwright end-to-end UI shell & Workbench verification suite
├── docs/                         # Architecture specs, Stitch UX baselines & live screenshot evidence
├── LICENSE                       # MIT License
└── NOTICE.md                     # Bilingual (EN/ZH) upstream attribution & zero-/ee compliance statement
```

## License & Open-Source Compliance

- Released under the **[MIT License](LICENSE)**.
- Built strictly as an independent external sidecar atop the **unmodified official `langfuse/langfuse:4.79.0` OSS container image** (MIT License). Contains **zero** upstream `/ee` commercial code—see **[NOTICE.md](NOTICE.md)** for the full bilingual compliance and attribution notice.
- Also explore our companion evaluation methodology & engineering guides at **[https://treeeval.github.io/](https://treeeval.github.io/)**.
