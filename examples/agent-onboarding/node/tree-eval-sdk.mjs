// tree_eval 业务方 Agent 零依赖 Node.js 接入层（Node 20+ 原生 fetch + AsyncLocalStorage）。
// 核心设计约束：
// 1. 零第三方运行时依赖：仅依赖 node:async_hooks 与 node:crypto 原生模块；
// 2. 零污染业务返回值：包装器与生成记录器仅在旁路采集 Span，业务函数入参与返回值保持原样；
// 3. 原生对接 v4 events_only 协议：POST /api/public/otel/v1/traces（x-langfuse-ingestion-version: 4）
//    上报三节点调用链与 6 项实验绑定属性，并提供四项证据链自动体检函数 diagnoseTrace()。

import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";

const traceStorage = new AsyncLocalStorage();
let lastTraceId = null;

export function getLastTraceId() {
  return lastTraceId;
}

function randomHex(bytes) {
  return crypto.randomBytes(bytes).toString("hex");
}

function redactSecrets(text) {
  if (typeof text !== "string" || text.length === 0) return "";
  return text
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "[REDACTED]")
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, "[REDACTED]")
    .replace(/\bgh[opsu]_[A-Za-z0-9_]{12,}\b/g, "[REDACTED]")
    .replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, "[REDACTED]");
}

function serializePayload(value) {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return redactSecrets(value);
  try {
    return redactSecrets(JSON.stringify(value));
  } catch {
    return redactSecrets(String(value));
  }
}

function kvStr(key, value) {
  if (value === undefined || value === null) return null;
  const text = typeof value === "string" ? value : serializePayload(value);
  return { key, value: { stringValue: text } };
}

function kvInt(key, value) {
  return { key, value: { intValue: Math.trunc(Number(value) || 0) } };
}

function nowUnixNano() {
  return BigInt(Date.now()) * 1_000_000n + (process.hrtime.bigint() % 1_000_000n);
}

function nsToIso(nsBigInt) {
  return new Date(Number(BigInt(nsBigInt) / 1_000_000n)).toISOString();
}

export class TreeEvalClient {
  constructor(options = {}) {
    this.host = (options.host || process.env.TREE_EVAL_HOST || "http://localhost:4180").replace(/\/$/, "");
    this.publicKey = options.publicKey || process.env.TREE_EVAL_PUBLIC_KEY || "";
    this.secretKey = options.secretKey || process.env.TREE_EVAL_SECRET_KEY || "";
    this.serviceName = options.serviceName || process.env.TREE_EVAL_SERVICE_NAME || "business-agent-node";
    this.environment = options.environment || process.env.TREE_EVAL_ENVIRONMENT || "default";
    this.pendingFlushes = new Set();
  }

  resolvedHost() {
    return (process.env.TREE_EVAL_HOST || this.host || "http://localhost:4180").replace(/\/$/, "");
  }

  authHeader() {
    const pk = this.publicKey || process.env.TREE_EVAL_PUBLIC_KEY || "";
    const sk = this.secretKey || process.env.TREE_EVAL_SECRET_KEY || "";
    return "Basic " + Buffer.from(`${pk}:${sk}`, "utf8").toString("base64");
  }

  async requestJson(method, pathname, body, extraHeaders = {}, timeoutMs = 20000) {
    const headers = {
      authorization: this.authHeader(),
      accept: "application/json",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...extraHeaders,
    };
    const response = await fetch(this.resolvedHost() + pathname, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`tree_eval API ${method} ${pathname} HTTP ${response.status}: ${text.slice(0, 300)}`);
    }
    return text.trim() ? JSON.parse(text) : {};
  }

  async sendSpans(spans) {
    if (!Array.isArray(spans) || spans.length === 0) return;
    const payload = {
      resourceSpans: [
        {
          resource: { attributes: [kvStr("service.name", this.serviceName)] },
          scopeSpans: [
            {
              scope: { name: "tree-eval-onboarding-sdk-node", version: "1.0.0" },
              spans,
            },
          ],
        },
      ],
    };
    await this.requestJson("POST", "/api/public/otel/v1/traces", payload, {
      "x-langfuse-ingestion-version": "4",
    });
  }

  enqueueSpans(spans) {
    const task = this.sendSpans(spans)
      .catch(() => {
        // 旁路异步上报失败不阻塞或污染业务主流程
      })
      .finally(() => {
        this.pendingFlushes.delete(task);
      });
    this.pendingFlushes.add(task);
    return task;
  }

  async flush() {
    await Promise.allSettled([...this.pendingFlushes]);
  }

  async postScore({
    traceId,
    observationId,
    name,
    value,
    dataType = "NUMERIC",
    comment,
    scoreId,
    timestamp,
    metadata,
  }) {
    const payload = {
      id: scoreId || `score-${traceId.slice(0, 12)}-${randomHex(4)}`,
      traceId,
      name,
      value,
      dataType,
      ...(observationId ? { observationId } : {}),
      ...(comment ? { comment: redactSecrets(String(comment)) } : {}),
      ...(timestamp ? { timestamp } : {}),
      ...(metadata && typeof metadata === "object" && Object.keys(metadata).length > 0 ? { metadata } : {}),
    };
    return this.requestJson("POST", "/api/public/scores", payload);
  }
}

let defaultClient = new TreeEvalClient();

export function configure(options = {}) {
  defaultClient = new TreeEvalClient(options);
  return defaultClient;
}

export function getClient() {
  return defaultClient;
}

export async function flush() {
  await defaultClient.flush();
}

export async function postScore(options) {
  return defaultClient.postScore(options);
}
export const post_score = postScore;

const BEFORE_EXIT_HOOK_KEY = Symbol.for("tree_eval.onboarding.node.beforeExitRegistered");
if (typeof process !== "undefined" && typeof process.on === "function" && !globalThis[BEFORE_EXIT_HOOK_KEY]) {
  globalThis[BEFORE_EXIT_HOOK_KEY] = true;
  let exitFlushRunning = false;
  process.on("beforeExit", async () => {
    if (exitFlushRunning) return;
    if (!defaultClient || defaultClient.pendingFlushes.size === 0) return;
    exitFlushRunning = true;
    try {
      await flush();
    } finally {
      exitFlushRunning = false;
    }
  });
}

function buildOtelSpan(traceState, spec) {
  const startNs = spec.startNs;
  const endNs = spec.endNs > startNs ? spec.endNs : startNs + 1_000_000n;
  const attrs = [
    kvStr("langfuse.trace.name", traceState.traceName || spec.name),
    kvStr("langfuse.environment", traceState.environment || "default"),
    kvStr("langfuse.observation.type", spec.obsType),
    kvStr("langfuse.observation.level", spec.errorMessage ? "ERROR" : "DEFAULT"),
    kvStr("langfuse.observation.input", serializePayload(spec.input)),
    kvStr("langfuse.observation.output", serializePayload(spec.output)),
  ];

  if (traceState.sessionId) {
    attrs.push(kvStr("langfuse.session.id", traceState.sessionId));
    attrs.push(kvStr("session.id", traceState.sessionId));
  }
  if (traceState.userId) {
    attrs.push(kvStr("langfuse.user.id", traceState.userId));
    attrs.push(kvStr("user.id", traceState.userId));
  }
  const safeError = spec.errorMessage ? redactSecrets(String(spec.errorMessage)) : null;
  if (safeError) {
    attrs.push(kvStr("langfuse.observation.status_message", safeError));
  }
  if (spec.metadata && typeof spec.metadata === "object") {
    for (const [k, v] of Object.entries(spec.metadata)) {
      attrs.push(kvStr(`langfuse.observation.metadata.${k}`, serializePayload(v)));
    }
  }
  if (spec.obsType === "generation") {
    const inTok = Math.max(0, Math.trunc(Number(spec.inputTokens) || 0));
    const outTok = Math.max(0, Math.trunc(Number(spec.outputTokens) || 0));
    const totalTok = inTok + outTok;
    const modelName = spec.model || "unknown-model";
    attrs.push(
      kvStr("langfuse.observation.model.name", modelName),
      kvStr("gen_ai.request.model", modelName),
      kvStr("langfuse.observation.usage_details", JSON.stringify({ input: inTok, output: outTok, total: totalTok })),
      kvInt("gen_ai.usage.input_tokens", inTok),
      kvInt("gen_ai.usage.output_tokens", outTok),
      kvInt("gen_ai.usage.total_tokens", totalTok),
    );
  }
  if (traceState.experiment) {
    const exp = traceState.experiment;
    attrs.push(
      kvStr("langfuse.experiment.id", exp.id),
      kvStr("langfuse.experiment.name", exp.name),
      kvStr("langfuse.experiment.dataset.id", exp.datasetId),
      kvStr("langfuse.experiment.item.id", exp.itemId),
      kvStr("langfuse.experiment.item.root_observation_id", exp.rootObservationId),
      kvStr("langfuse.experiment.item.expected_output", exp.expectedOutput),
    );
  }

  const span = {
    traceId: traceState.traceId,
    spanId: spec.spanId,
    name: spec.name,
    kind: 1,
    startTimeUnixNano: startNs.toString(),
    endTimeUnixNano: endNs.toString(),
    attributes: attrs.filter(Boolean),
    status: safeError ? { code: 2, message: safeError } : { code: 1 },
  };
  if (spec.parentSpanId) {
    span.parentSpanId = spec.parentSpanId;
  }
  return span;
}

export function traceAgent(nameOrFn, maybeFn, options = {}) {
  const fn = typeof nameOrFn === "function" ? nameOrFn : maybeFn;
  const spanName = typeof nameOrFn === "string" ? nameOrFn : (fn.name || "agent-run");

  return function wrappedAgent(...args) {
    const currentCtx = traceStorage.getStore();
    let ownsTrace = false;
    let traceState;
    let thisSpanId;
    let parentSpanId = null;

    let isRootSpan = false;

    if (!currentCtx) {
      ownsTrace = true;
      isRootSpan = true;
      const rootSpanId = randomHex(8);
      traceState = {
        traceId: randomHex(16),
        rootSpanId,
        rootStartNs: null,
        rootClaimed: true,
        traceName: spanName,
        sessionId: options.sessionId || null,
        userId: options.userId || null,
        environment: getClient().environment,
        experiment: null,
        spans: [],
      };
      thisSpanId = rootSpanId;
    } else if (!currentCtx.traceState.rootClaimed) {
      isRootSpan = true;
      traceState = currentCtx.traceState;
      traceState.rootClaimed = true;
      if (!traceState.traceName) traceState.traceName = spanName;
      thisSpanId = traceState.rootSpanId;
    } else {
      traceState = currentCtx.traceState;
      thisSpanId = randomHex(8);
      parentSpanId = currentCtx.currentSpanId || traceState.rootSpanId;
    }

    const inputValue = args.length === 1 ? args[0] : args;
    const startNs = nowUnixNano();
    if (isRootSpan) {
      traceState.rootStartNs = startNs;
    }
    const spanObsType = isRootSpan ? "agent" : (options.obsType || "agent");

    const finalize = (outputValue, errorMessage = null) => {
      traceState.spans.push(
        buildOtelSpan(traceState, {
          spanId: thisSpanId,
          parentSpanId,
          name: spanName,
          obsType: spanObsType,
          startNs,
          endNs: nowUnixNano(),
          input: inputValue,
          output: outputValue,
          errorMessage,
        }),
      );
      lastTraceId = traceState.traceId;
      if (ownsTrace) {
        getClient().enqueueSpans(traceState.spans);
      }
    };

    return traceStorage.run({ traceState, currentSpanId: thisSpanId }, () => {
      try {
        const out = fn.apply(this, args);
        if (out && typeof out.then === "function") {
          return out.then(
            (resolved) => {
              finalize(resolved, null);
              return resolved;
            },
            (err) => {
              finalize(undefined, err instanceof Error ? `${err.name}: ${err.message}` : String(err));
              throw err;
            },
          );
        }
        finalize(out, null);
        return out;
      } catch (err) {
        finalize(undefined, err instanceof Error ? `${err.name}: ${err.message}` : String(err));
        throw err;
      }
    });
  };
}

function wrapChildNode(obsType, nameOrFn, maybeFn) {
  const fn = typeof nameOrFn === "function" ? nameOrFn : maybeFn;
  const spanName = typeof nameOrFn === "string" ? nameOrFn : (fn.name || obsType);

  return function wrappedChild(...args) {
    const currentCtx = traceStorage.getStore();
    if (!currentCtx) {
      return fn.apply(this, args);
    }
    const { traceState } = currentCtx;
    const thisSpanId = randomHex(8);
    const parentSpanId = currentCtx.currentSpanId || traceState.rootSpanId;
    const inputValue = args.length === 1 ? args[0] : args;
    const startNs = nowUnixNano();

    const finalize = (outputValue, errorMessage = null) => {
      traceState.spans.push(
        buildOtelSpan(traceState, {
          spanId: thisSpanId,
          parentSpanId,
          name: spanName,
          obsType,
          startNs,
          endNs: nowUnixNano(),
          input: inputValue,
          output: outputValue,
          errorMessage,
        }),
      );
    };

    return traceStorage.run({ traceState, currentSpanId: thisSpanId }, () => {
      try {
        const out = fn.apply(this, args);
        if (out && typeof out.then === "function") {
          return out.then(
            (resolved) => {
              finalize(resolved, null);
              return resolved;
            },
            (err) => {
              finalize(undefined, err instanceof Error ? `${err.name}: ${err.message}` : String(err));
              throw err;
            },
          );
        }
        finalize(out, null);
        return out;
      } catch (err) {
        finalize(undefined, err instanceof Error ? `${err.name}: ${err.message}` : String(err));
        throw err;
      }
    });
  };
}

export function traceRetriever(nameOrFn, maybeFn) {
  return wrapChildNode("retriever", nameOrFn, maybeFn);
}

export function traceTool(nameOrFn, maybeFn) {
  return wrapChildNode("tool", nameOrFn, maybeFn);
}

export function recordGeneration({
  name = "llm-generation",
  model,
  input,
  output,
  inputTokens = 0,
  outputTokens = 0,
  durationMs = 12,
  metadata = null,
}) {
  const currentCtx = traceStorage.getStore();
  if (!currentCtx) return output;
  const { traceState, currentSpanId } = currentCtx;
  const endNs = nowUnixNano();
  const durNs = BigInt(Math.max(1, Math.round(Number(durationMs) || 12))) * 1_000_000n;
  traceState.spans.push(
    buildOtelSpan(traceState, {
      spanId: randomHex(8),
      parentSpanId: currentSpanId || traceState.rootSpanId,
      name,
      obsType: "generation",
      startNs: endNs - durNs,
      endNs,
      input,
      output,
      model,
      inputTokens,
      outputTokens,
      metadata,
    }),
  );
  return output;
}

async function fetchDatasetWithItems(cli, datasetName) {
  const encoded = encodeURIComponent(datasetName);
  const dataset = await cli.requestJson("GET", `/api/public/v2/datasets/${encoded}`);
  if (Array.isArray(dataset.items) && dataset.items.length > 0) {
    return dataset;
  }
  const items = [];
  let page = 1;
  while (true) {
    const resp = await cli.requestJson("GET", `/api/public/dataset-items?datasetName=${encoded}&page=${page}&limit=100`);
    const batch = (resp.data || []).filter((row) => row.status !== "ARCHIVED");
    items.push(...batch);
    const totalPages = Number(resp.meta?.totalPages || 1);
    if (page >= totalPages) break;
    page += 1;
  }
  dataset.items = items;
  return dataset;
}

function withTimeout(promiseFactory, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Task timed out after ${timeoutMs}ms`)), timeoutMs);
    Promise.resolve()
      .then(promiseFactory)
      .then(
        (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        },
      );
  });
}

export async function runExperiment({
  datasetName,
  runName,
  task,
  evaluators = [],
  concurrency = 4,
  timeoutMs = 30000,
  runId,
  client,
}) {
  const cli = client || getClient();
  const dataset = await fetchDatasetWithItems(cli, datasetName);
  const datasetId = dataset.id;
  const projectId = dataset.projectId || "default";
  const items = dataset.items || [];
  const experimentId = runId || `exp-${randomHex(6)}`;

  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const index = cursor++;
      const item = items[index];
      const traceId = randomHex(16);
      const rootObservationId = randomHex(8);
      const expectedOutput = item.expectedOutput;
      const traceState = {
        traceId,
        rootSpanId: rootObservationId,
        rootClaimed: false,
        traceName: runName,
        sessionId: `${experimentId}-${item.id}`,
        userId: "experiment-runner",
        environment: cli.environment,
        experiment: {
          id: experimentId,
          name: runName,
          datasetId,
          itemId: item.id,
          rootObservationId,
          expectedOutput: serializePayload(expectedOutput),
        },
        spans: [],
      };

      const startNs = nowUnixNano();
      traceState.rootStartNs = startNs;
      let output;
      let errorMessage = null;
      const effectiveTimeoutMs = Math.max(50, Number(timeoutMs) || 30000);
      await traceStorage.run({ traceState, currentSpanId: rootObservationId }, async () => {
        try {
          output = await withTimeout(() => task(item), effectiveTimeoutMs);
        } catch (err) {
          errorMessage = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
        } finally {
          if (!traceState.rootClaimed) {
            traceState.spans.unshift(
              buildOtelSpan(traceState, {
                spanId: rootObservationId,
                parentSpanId: null,
                name: "agent-run",
                obsType: "agent",
                startNs,
                endNs: nowUnixNano(),
                input: item.input,
                output,
                errorMessage,
              }),
            );
          }
        }
      });

      await cli.sendSpans(traceState.spans);

      const rootTimestamp = nsToIso(traceState.rootStartNs || startNs);
      const recordedScores = [];
      for (let eIdx = 0; eIdx < evaluators.length; eIdx += 1) {
        const evaluator = evaluators[eIdx];
        const raw = await evaluator({
          item,
          input: item.input,
          output,
          expectedOutput,
          expected_output: expectedOutput,
          traceId,
          rootObservationId,
        });
        const list = Array.isArray(raw) ? raw : raw !== undefined && raw !== null ? [raw] : [];
        for (let sIdx = 0; sIdx < list.length; sIdx += 1) {
          const entry = typeof list[sIdx] === "number"
            ? { name: evaluator.name || `metric_${eIdx}`, value: list[sIdx] }
            : list[sIdx];
          const rawObsId = entry.observationId || entry.observation_id || null;
          const scoreMeta = entry.metadata && typeof entry.metadata === "object" ? { ...entry.metadata } : {};
          if (rawObsId && rawObsId !== rootObservationId) {
            scoreMeta.targetObservationId = rawObsId;
          } else if (entry.targetObservationId || entry.target_observation_id) {
            scoreMeta.targetObservationId = entry.targetObservationId || entry.target_observation_id;
          }
          await cli.postScore({
            traceId,
            observationId: rootObservationId,
            timestamp: rootTimestamp,
            name: entry.name,
            value: entry.value,
            dataType: entry.dataType || entry.data_type || "NUMERIC",
            comment: entry.comment,
            metadata: Object.keys(scoreMeta).length > 0 ? scoreMeta : undefined,
            scoreId: entry.scoreId || entry.score_id || `${experimentId}-${item.id}-s${eIdx}-${sIdx}`,
          });
          recordedScores.push({ name: entry.name, value: entry.value });
        }
      }

      results[index] = {
        itemId: item.id,
        traceId,
        rootObservationId,
        output,
        error: errorMessage,
        scores: recordedScores,
      };
    }
  }

  const workerCount = Math.max(1, Math.min(Number(concurrency) || 1, Math.max(1, items.length)));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const compareUrl = `${cli.resolvedHost()}/project/${projectId}/datasets/${datasetId}/experiments`;
  return {
    experimentId,
    runName,
    datasetId,
    datasetName,
    projectId,
    itemCount: results.length,
    traceIds: results.map((r) => r.traceId),
    compareUrl,
    items: results,
  };
}

export const REQUIRED_EXPERIMENT_ATTRS = [
  "attributes.langfuse.experiment.id",
  "attributes.langfuse.experiment.name",
  "attributes.langfuse.experiment.dataset.id",
  "attributes.langfuse.experiment.item.id",
  "attributes.langfuse.experiment.item.root_observation_id",
  "attributes.langfuse.experiment.item.expected_output",
];

export async function diagnoseTrace(traceId, options = {}) {
  const { requireExperiment = true, timeoutMs = 20000, client } = options;
  const cli = client || getClient();
  const encoded = encodeURIComponent(traceId);
  const deadline = Date.now() + Math.max(1000, Number(timeoutMs) || 20000);
  let rows = [];

  while (Date.now() < deadline) {
    const resp = await cli.requestJson(
      "GET",
      `/api/public/v2/observations?traceId=${encoded}&limit=100&fields=core,basic,io,model,usage,metadata,trace_context`,
    );
    rows = resp.data || [];
    const hasRoot = rows.some((r) => r.isRootObservation || !r.parentObservationId);
    const hasGen = rows.some((r) => String(r.type || "").toUpperCase() === "GENERATION");
    if (hasRoot && hasGen && rows.length >= 3) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  const byId = new Set(rows.map((r) => r.id).filter(Boolean));
  const root = rows.find((r) => r.isRootObservation || !r.parentObservationId) || null;
  const nonEmpty = (val) => val !== undefined && val !== null && serializePayload(val).trim().length > 0;

  const rootConnectedWithIo = Boolean(root && nonEmpty(root.input) && nonEmpty(root.output));
  const hasRetrieverOrTool = rows.some(
    (r) => r.parentObservationId && byId.has(r.parentObservationId) && ["RETRIEVER", "TOOL"].includes(String(r.type || "").toUpperCase()),
  );
  const obsTokens = (obs) => {
    const total = Number(obs.totalUsage || 0);
    if (total > 0) return total;
    const sum = Number(obs.inputUsage || 0) + Number(obs.outputUsage || 0);
    if (sum > 0) return sum;
    return Number(obs.metadata?.["attributes.gen_ai.usage.total_tokens"] || 0);
  };
  const hasGenerationWithTokens = rows.some(
    (r) => r.parentObservationId && byId.has(r.parentObservationId) && String(r.type || "").toUpperCase() === "GENERATION" && obsTokens(r) > 0,
  );
  const experimentBindingComplete =
    rows.length > 0 && rows.every((r) => REQUIRED_EXPERIMENT_ATTRS.every((key) => nonEmpty(r.metadata?.[key])));

  const checks = {
    rootConnectedWithIo,
    hasRetrieverOrTool,
    hasGenerationWithTokens,
    experimentBindingComplete,
  };
  const required = requireExperiment
    ? Object.values(checks)
    : [rootConnectedWithIo, hasRetrieverOrTool, hasGenerationWithTokens];

  return {
    ok: required.every(Boolean),
    traceId,
    observationCount: rows.length,
    checks,
  };
}

// 同时导出 snake_case 别名，与 Python 版命名保持直觉对齐
export const trace_agent = traceAgent;
export const trace_retriever = traceRetriever;
export const trace_tool = traceTool;
export const record_generation = recordGeneration;
export const run_experiment = runExperiment;
export const diagnose_trace = diagnoseTrace;
export const get_last_trace_id = getLastTraceId;
