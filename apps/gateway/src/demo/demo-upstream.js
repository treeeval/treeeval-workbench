import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createDemoStore } from "./demo-store.js";

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": String(body.length),
    ...extraHeaders,
  });
  res.end(body);
}

async function readBodyText(req, maxBytes = 4 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error("Payload too large");
      err.httpStatus = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readJson(req) {
  const raw = (await readBodyText(req)).trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function paginate(items, searchParams, defaultLimit = 50) {
  const limit = Math.max(1, Math.min(500, Number(searchParams.get("limit")) || defaultLimit));
  const cursorRaw = searchParams.get("cursor");
  if (cursorRaw !== null && cursorRaw !== "") {
    const offset = Math.max(0, Number(cursorRaw) || 0);
    const slice = items.slice(offset, offset + limit);
    const nextOffset = offset + slice.length;
    return {
      data: slice,
      meta: {
        totalItems: items.length,
        limit,
        cursor: nextOffset < items.length ? String(nextOffset) : null,
      },
    };
  }
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const totalPages = Math.max(1, Math.ceil(items.length / limit));
  const start = (page - 1) * limit;
  const slice = items.slice(start, start + limit);
  const nextOffset = start + slice.length;
  return {
    data: slice,
    meta: {
      page,
      limit,
      totalItems: items.length,
      totalPages,
      cursor: page === 1 && nextOffset < items.length && !searchParams.has("page") ? String(nextOffset) : null,
    },
  };
}

function parseTrpcInput(method, requestUrl, bodyObj) {
  if (method === "GET") {
    const raw = requestUrl.searchParams.get("input");
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed?.["0"]?.json ?? parsed?.json ?? parsed;
    } catch {
      return {};
    }
  }
  return bodyObj?.["0"]?.json ?? bodyObj?.json ?? bodyObj ?? {};
}

export function createDemoUpstreamServer(options = {}) {
  const store = options.store || createDemoStore(options);

  const server = http.createServer(async (req, res) => {
    try {
      const requestUrl = new URL(req.url || "/", "http://demo-upstream.local");
      const pathname = requestUrl.pathname.replace(/\/+$/, "") || "/";
      const method = String(req.method || "GET").toUpperCase();

      if ((pathname === "/api/public/health" || pathname === "/api/health") && (method === "GET" || method === "HEAD")) {
        sendJson(res, 200, {
          status: "OK",
          version: "4.79.0-demo-sandbox",
          demoMode: true,
          provenance: store.provenance,
        });
        return;
      }

      if (pathname === "/api/auth/csrf" && method === "GET") {
        sendJson(
          res,
          200,
          { csrfToken: "demo-csrf-token" },
          { "set-cookie": "next-auth.csrf-token=demo-csrf-token; Path=/; HttpOnly; SameSite=Lax" },
        );
        return;
      }

      if (pathname === "/api/auth/callback/credentials" && method === "POST") {
        await readBodyText(req);
        sendJson(
          res,
          200,
          { url: "/" },
          {
            "set-cookie": [
              "next-auth.session-token=demo-session-token; Path=/; HttpOnly; SameSite=Lax",
              "zhiwei_demo_signed_out=; Path=/; Max-Age=0; SameSite=Lax",
            ],
          },
        );
        return;
      }

      if (pathname === "/api/auth/signout" && method === "POST") {
        await readBodyText(req);
        sendJson(
          res,
          200,
          { url: "/auth/sign-in" },
          {
            "set-cookie": [
              "next-auth.session-token=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
              "zhiwei_demo_signed_out=1; Path=/; SameSite=Lax",
            ],
          },
        );
        return;
      }

      if (pathname === "/api/auth/session" && (method === "GET" || method === "POST")) {
        if (method === "POST") await readBodyText(req);
        const cookie = String(req.headers.cookie || "");
        if (cookie.includes("zhiwei_demo_signed_out=1")) {
          sendJson(res, 200, {});
          return;
        }
        sendJson(res, 200, store.buildAuthSession());
        return;
      }

      if (pathname.startsWith("/api/trpc/")) {
        const procedure = pathname.slice("/api/trpc/".length);
        const bodyObj = method === "POST" ? await readJson(req) : {};
        const input = parseTrpcInput(method, requestUrl, bodyObj);
        const replyTrpc = (data) => sendJson(res, 200, [{ result: { data: { json: data } } }]);
        const replyTrpcErr = (status, message) =>
          sendJson(res, status, [{ error: { json: { message, data: { httpStatus: status } } } }]);

        if (procedure === "projects.create" && method === "POST") {
          const created = store.createProject({ name: input.name, orgId: input.orgId });
          replyTrpc(created);
          return;
        }
        if (procedure === "projects.delete" && method === "POST") {
          const ok = store.deleteProject(String(input.projectId || ""));
          replyTrpc({ success: ok });
          return;
        }
        if (procedure === "projectApiKeys.byProjectId" && method === "GET") {
          const proj = store.getProject(String(input.projectId || ""));
          if (!proj) {
            replyTrpcErr(404, "项目不存在");
            return;
          }
          replyTrpc(
            proj.apiKeys.map((k) => ({
              id: k.id,
              name: k.name,
              note: k.note,
              publicKey: k.publicKey,
              displaySecretKey: k.displaySecretKey,
              createdAt: k.createdAt,
            })),
          );
          return;
        }
        if (procedure === "projectApiKeys.create" && method === "POST") {
          const created = store.createProjectApiKey(
            String(input.projectId || ""),
            String(input.name || input.note || "tree_eval 接入密钥"),
          );
          if (!created) {
            replyTrpcErr(404, "项目不存在");
            return;
          }
          replyTrpc(created);
          return;
        }
        if (procedure === "projectApiKeys.delete" && method === "POST") {
          const ok = store.deleteProjectApiKey(String(input.projectId || ""), String(input.id || ""));
          replyTrpc({ success: ok });
          return;
        }
        replyTrpcErr(404, `未知的 tRPC 过程: ${procedure}`);
        return;
      }

      if (pathname.startsWith("/api/public/")) {
        const project = store.resolveProjectByBasicAuth(req.headers.authorization);
        if (!project) {
          sendJson(res, 401, { error: "Unauthorized", message: "Invalid Basic Auth API keys" });
          return;
        }

        if (pathname === "/api/public/models" && method === "GET") {
          sendJson(res, 200, paginate(project.models, requestUrl.searchParams, 50));
          return;
        }
        if (pathname === "/api/public/models" && method === "POST") {
          const body = await readJson(req);
          const created = {
            id: store.randomId("model"),
            projectId: project.id,
            modelName: String(body.modelName || ""),
            matchPattern: String(body.matchPattern || ""),
            unit: String(body.unit || "TOKENS"),
            inputPrice: Number(body.inputPrice || 0),
            outputPrice: Number(body.outputPrice || 0),
            totalPrice: Number(body.totalPrice || 0),
            isLangfuseManaged: false,
          };
          project.models.push(created);
          sendJson(res, 200, created);
          return;
        }
        const modelDelMatch = pathname.match(/^\/api\/public\/models\/([^/]+)$/);
        if (modelDelMatch && method === "DELETE") {
          const id = decodeURIComponent(modelDelMatch[1]);
          project.models = project.models.filter((m) => m.id !== id);
          sendJson(res, 200, { id, deleted: true });
          return;
        }

        if (pathname === "/api/public/score-configs" && method === "GET") {
          sendJson(res, 200, paginate(project.scoreConfigs, requestUrl.searchParams, 100));
          return;
        }
        if (pathname === "/api/public/score-configs" && method === "POST") {
          const body = await readJson(req);
          const created = {
            id: store.randomId("sc"),
            name: String(body.name || ""),
            dataType: String(body.dataType || "NUMERIC"),
            minValue: body.minValue ?? 0,
            maxValue: body.maxValue ?? 1,
            description: String(body.description || ""),
            isArchived: false,
            createdAt: new Date().toISOString(),
          };
          project.scoreConfigs.push(created);
          sendJson(res, 200, created);
          return;
        }

        if (pathname === "/api/public/annotation-queues" && method === "GET") {
          sendJson(res, 200, paginate(project.annotationQueues, requestUrl.searchParams, 50));
          return;
        }
        if (pathname === "/api/public/annotation-queues" && method === "POST") {
          const body = await readJson(req);
          const created = {
            id: store.randomId("queue"),
            projectId: project.id,
            name: String(body.name || "人工复核队列"),
            description: String(body.description || ""),
            scoreConfigIds: Array.isArray(body.scoreConfigIds) ? body.scoreConfigIds : [],
            createdAt: new Date().toISOString(),
          };
          project.annotationQueues.push(created);
          project.queueItemsByQueueId.set(created.id, []);
          sendJson(res, 200, created);
          return;
        }
        const queueItemsMatch = pathname.match(/^\/api\/public\/annotation-queues\/([^/]+)\/items$/);
        if (queueItemsMatch) {
          const qid = decodeURIComponent(queueItemsMatch[1]);
          const list = project.queueItemsByQueueId.get(qid) || [];
          if (method === "GET") {
            sendJson(res, 200, paginate(list, requestUrl.searchParams, 100));
            return;
          }
          if (method === "POST") {
            const body = await readJson(req);
            const item = {
              id: store.randomId("qitem"),
              queueId: qid,
              objectId: String(body.objectId || ""),
              objectType: String(body.objectType || "TRACE"),
              status: String(body.status || "PENDING"),
              createdAt: new Date().toISOString(),
              completedAt: null,
            };
            list.push(item);
            project.queueItemsByQueueId.set(qid, list);
            sendJson(res, 200, item);
            return;
          }
        }

        if (pathname === "/api/public/v2/datasets" && method === "GET") {
          const list = [...project.datasetsByName.values()].map((d) => ({
            id: d.id,
            projectId: project.id,
            name: d.name,
            description: d.description,
            metadata: d.metadata,
            createdAt: d.createdAt,
            updatedAt: d.updatedAt,
          }));
          sendJson(res, 200, paginate(list, requestUrl.searchParams, 50));
          return;
        }
        if (pathname === "/api/public/v2/datasets" && method === "POST") {
          const body = await readJson(req);
          const name = String(body.name || "").trim();
          if (!name) {
            sendJson(res, 400, { message: "Dataset name is required" });
            return;
          }
          let ds = project.datasetsByName.get(name);
          if (!ds) {
            ds = {
              id: store.randomId("ds"),
              projectId: project.id,
              name,
              description: String(body.description || ""),
              metadata: body.metadata || {},
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              items: [],
            };
            project.datasetsByName.set(ds.name, ds);
            project.datasetsById.set(ds.id, ds);
          } else {
            if (body.description !== undefined) ds.description = String(body.description);
            if (body.metadata !== undefined) ds.metadata = body.metadata;
            ds.updatedAt = new Date().toISOString();
          }
          sendJson(res, 200, {
            id: ds.id,
            projectId: project.id,
            name: ds.name,
            description: ds.description,
            metadata: ds.metadata,
            createdAt: ds.createdAt,
            updatedAt: ds.updatedAt,
          });
          return;
        }
        const dsGetMatch = pathname.match(/^\/api\/public\/v2\/datasets\/([^/]+)$/);
        if (dsGetMatch && method === "GET") {
          const name = decodeURIComponent(dsGetMatch[1]);
          const ds = project.datasetsByName.get(name) || project.datasetsById.get(name);
          if (!ds) {
            sendJson(res, 404, { message: `Dataset not found: ${name}` });
            return;
          }
          sendJson(res, 200, ds);
          return;
        }

        if (pathname === "/api/public/dataset-items" && method === "GET") {
          const dsName = requestUrl.searchParams.get("datasetName") || "";
          const dsId = requestUrl.searchParams.get("datasetId") || "";
          let items = [];
          if (dsName) {
            items = project.datasetsByName.get(dsName)?.items || [];
          } else if (dsId) {
            items = project.datasetsById.get(dsId)?.items || [];
          } else {
            for (const ds of project.datasetsByName.values()) items.push(...ds.items);
          }
          sendJson(res, 200, paginate(items, requestUrl.searchParams, 100));
          return;
        }
        if (pathname === "/api/public/dataset-items" && method === "POST") {
          const body = await readJson(req);
          const dsName = String(body.datasetName || "").trim();
          let ds = project.datasetsByName.get(dsName);
          if (!ds && dsName) {
            ds = {
              id: store.randomId("ds"),
              projectId: project.id,
              name: dsName,
              description: "",
              metadata: {},
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              items: [],
            };
            project.datasetsByName.set(ds.name, ds);
            project.datasetsById.set(ds.id, ds);
          }
          if (!ds) {
            sendJson(res, 400, { message: "datasetName is required" });
            return;
          }
          const id = body.id ? String(body.id) : store.randomId("item");
          const item = {
            id,
            datasetId: ds.id,
            datasetName: ds.name,
            projectId: project.id,
            status: body.status || "ACTIVE",
            input: body.input ?? null,
            expectedOutput: body.expectedOutput ?? null,
            metadata: body.metadata || {},
            createdAt: new Date().toISOString(),
          };
          const existingIdx = ds.items.findIndex((x) => x.id === id);
          if (existingIdx >= 0) ds.items[existingIdx] = item;
          else ds.items.push(item);
          ds.updatedAt = new Date().toISOString();
          sendJson(res, 200, item);
          return;
        }

        if (pathname === "/api/public/otel/v1/traces" && method === "POST") {
          const body = await readJson(req);
          const summary = store.ingestOtlpTraces(project, body);
          sendJson(res, 200, { partialSuccess: {}, acceptedSpans: summary.accepted });
          return;
        }

        if (pathname === "/api/public/v2/observations" && method === "GET") {
          const traceId = requestUrl.searchParams.get("traceId") || "";
          const fromStartTime = requestUrl.searchParams.get("fromStartTime") || "";
          const minMs = fromStartTime && Number.isFinite(Date.parse(fromStartTime)) ? Date.parse(fromStartTime) : 0;
          let rows = project.observations;
          if (traceId) {
            rows = rows.filter((o) => o.traceId === traceId);
          }
          if (minMs > 0) {
            rows = rows.filter((o) => Date.parse(o.startTime || "") >= minMs);
          }
          const sorted = [...rows].sort((a, b) => Date.parse(b.startTime || 0) - Date.parse(a.startTime || 0));
          sendJson(res, 200, paginate(sorted, requestUrl.searchParams, 100));
          return;
        }

        if (pathname === "/api/public/scores" && method === "POST") {
          const body = await readJson(req);
          const saved = store.upsertScore(project, body);
          sendJson(res, 200, saved);
          return;
        }
        if ((pathname === "/api/public/v3/scores" || pathname === "/api/public/scores") && method === "GET") {
          const traceId = requestUrl.searchParams.get("traceId") || "";
          let rows = project.scores;
          if (traceId) {
            rows = rows.filter((s) => s.traceId === traceId);
          }
          const sorted = [...rows].sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0));
          sendJson(res, 200, paginate(sorted, requestUrl.searchParams, 100));
          return;
        }

        if (pathname === "/api/public/experiments" && method === "GET") {
          const fromStartTime = requestUrl.searchParams.get("fromStartTime") || "";
          const exps = store.listExperiments(project, fromStartTime);
          sendJson(res, 200, paginate(exps, requestUrl.searchParams, 50));
          return;
        }

        if (pathname === "/api/public/v2/prompts" && method === "GET") {
          const allPrompts = [];
          for (const versions of project.promptsByName.values()) {
            const latest = versions[versions.length - 1];
            if (latest) allPrompts.push(latest);
          }
          sendJson(res, 200, paginate(allPrompts, requestUrl.searchParams, 50));
          return;
        }
        if (pathname === "/api/public/v2/prompts" && method === "POST") {
          const body = await readJson(req);
          const name = String(body.name || "prompt");
          const list = project.promptsByName.get(name) || [];
          const created = {
            id: store.randomId("prompt"),
            name,
            version: list.length + 1,
            type: body.type || "text",
            labels: Array.isArray(body.labels) ? body.labels : ["latest"],
            prompt: body.prompt || "",
            createdAt: new Date().toISOString(),
          };
          list.push(created);
          project.promptsByName.set(name, list);
          sendJson(res, 200, created);
          return;
        }

        sendJson(res, 404, { error: "not_found", message: `Unsupported Public API route: ${pathname}` });
        return;
      }

      const demoProjMatch = pathname.match(/^\/api\/demo\/projects\/([^/]+)\/([a-z-]+)$/);
      if (demoProjMatch) {
        const projectId = decodeURIComponent(demoProjMatch[1]);
        const action = demoProjMatch[2];
        const project = store.getProject(projectId);
        if (!project) {
          sendJson(res, 404, { error: "project_not_found", message: "演示项目不存在" });
          return;
        }

        if (action === "snapshot" && method === "GET") {
          const datasets = [...project.datasetsByName.values()].map((d) => ({
            id: d.id,
            name: d.name,
            description: d.description,
            metadata: d.metadata,
            updatedAt: d.updatedAt,
            itemCount: d.items.length,
            items: d.items,
          }));
          const scoresByTrace = new Map();
          for (const sc of project.scores) {
            if (!scoresByTrace.has(sc.traceId)) scoresByTrace.set(sc.traceId, []);
            scoresByTrace.get(sc.traceId).push(sc);
          }
          const tracesById = new Map();
          for (const obs of project.observations) {
            if (!tracesById.has(obs.traceId)) {
              tracesById.set(obs.traceId, {
                traceId: obs.traceId,
                name: obs.traceName || obs.name || "agent-run",
                sessionId: obs.sessionId || "",
                environment: obs.environment || "default",
                experimentName: "",
                itemId: "",
                startTime: obs.startTime,
                endTime: obs.endTime,
                totalTokens: 0,
                totalCost: 0,
                spanCount: 0,
                toolCount: 0,
                genCount: 0,
                observations: [],
              });
            }
            const t = tracesById.get(obs.traceId);
            t.spanCount += 1;
            const upper = String(obs.type || "").toUpperCase();
            if (upper === "TOOL" || upper === "RETRIEVER") t.toolCount += 1;
            if (upper === "GENERATION") t.genCount += 1;
            t.totalTokens += Number(obs.totalUsage || 0);
            t.totalCost += Number(obs.calculatedTotalCost || 0);
            if (!obs.parentObservationId || obs.isRootObservation) {
              t.name = obs.traceName || obs.name || t.name;
              t.startTime = obs.startTime;
              t.endTime = obs.endTime || obs.startTime;
            }
            const expName = obs.metadata?.["attributes.langfuse.experiment.name"];
            if (expName) t.experimentName = String(expName);
            const itemId = obs.metadata?.["attributes.langfuse.experiment.item.id"];
            if (itemId) t.itemId = String(itemId);
            t.observations.push(obs);
          }
          const traces = [...tracesById.values()]
            .map((t) => {
              t.observations.sort((a, b) => Date.parse(a.startTime || 0) - Date.parse(b.startTime || 0));
              const scList = scoresByTrace.get(t.traceId) || [];
              const p0 = scList.find((s) => s.name === "p0_security_redline");
              const judge = scList.find((s) => s.name === "kimi_judge_quality" || s.name === "decision_accuracy");
              const sandbox = scList.find((s) => s.name === "sandbox_verification_pass");
              const latencyMs = Math.max(
                1,
                Date.parse(t.endTime || t.startTime || 0) - Date.parse(t.startTime || 0),
              );
              return {
                ...t,
                totalCost: Number(t.totalCost.toFixed(6)),
                latencyMs,
                p0Pass: p0 ? Number(p0.value) >= 1 : true,
                sandboxPass: sandbox ? Number(sandbox.value) >= 1 : null,
                judgeScore: judge ? Number(judge.value) : null,
                judgeComment: judge?.comment || "",
                scores: scList,
              };
            })
            .sort((a, b) => Date.parse(b.startTime || 0) - Date.parse(a.startTime || 0));

          const queues = project.annotationQueues.map((q) => ({
            ...q,
            items: project.queueItemsByQueueId.get(q.id) || [],
          }));
          const prompts = [];
          for (const [pName, versions] of project.promptsByName.entries()) {
            prompts.push({ name: pName, versions });
          }

          sendJson(res, 200, {
            ok: true,
            provenance: store.provenance,
            project: { id: project.id, name: project.name, orgName: project.orgName },
            datasets,
            experiments: store.listExperiments(project),
            traces,
            scores: project.scores.slice(0, 120),
            evaluators: project.evaluatorRules,
            queues,
            prompts,
            models: project.models,
            apiKeys: project.apiKeys.map((k) => ({
              id: k.id,
              name: k.name,
              publicKey: k.publicKey,
              displaySecretKey: k.displaySecretKey,
              createdAt: k.createdAt,
            })),
          });
          return;
        }

        if (action === "create-dataset" && method === "POST") {
          const body = await readJson(req);
          const name = String(body.name || "").trim();
          if (!name) {
            sendJson(res, 400, { message: "请输入数据集名称" });
            return;
          }
          if (project.datasetsByName.has(name)) {
            sendJson(res, 409, { message: `数据集 ${name} 已存在` });
            return;
          }
          const ds = {
            id: store.randomId("ds"),
            projectId: project.id,
            name,
            description: String(body.description || "自定义离线评测集"),
            metadata: { category: String(body.category || "自定义评测") },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            items: [],
          };
          if (body.templateId === "agent" || body.templateId === "qa") {
            const fileName = body.templateId === "agent" ? "dataset-agent.csv" : "dataset-qa.csv";
            const csvText = fs.readFileSync(path.join(store.dataDir, fileName), "utf8");
            const rows = store.parseCsvRows(csvText);
            ds.items = rows.map((r, i) => ({
              id: `${name}-item-0${i + 1}`,
              datasetId: ds.id,
              datasetName: ds.name,
              projectId: project.id,
              status: "ACTIVE",
              input: { query: r.input, ...(r.context ? { context: r.context } : {}) },
              expectedOutput: { answer: r.expected_output, ...(r.tool_trace ? { toolChain: r.tool_trace } : {}) },
              metadata: { group: body.templateId === "agent" ? "Agent轨迹" : "RAG问答", split: i < 4 ? "core" : "regression" },
              createdAt: new Date().toISOString(),
            }));
          }
          project.datasetsByName.set(ds.name, ds);
          project.datasetsById.set(ds.id, ds);
          sendJson(res, 200, { ok: true, dataset: ds });
          return;
        }

        if (action === "add-dataset-item" && method === "POST") {
          const body = await readJson(req);
          const dsName = String(body.datasetName || "").trim();
          const ds = project.datasetsByName.get(dsName);
          if (!ds) {
            sendJson(res, 404, { message: "目标数据集不存在" });
            return;
          }
          const inputText = String(body.input || "").trim();
          const expectedText = String(body.expectedOutput || "").trim();
          if (!inputText || !expectedText) {
            sendJson(res, 400, { message: "输入内容与期望输出均不能为空" });
            return;
          }
          let parsedInput = inputText;
          let parsedExpected = expectedText;
          try {
            if (inputText.startsWith("{") || inputText.startsWith("[")) parsedInput = JSON.parse(inputText);
            else parsedInput = { prompt: inputText };
          } catch {
            parsedInput = { prompt: inputText };
          }
          try {
            if (expectedText.startsWith("{") || expectedText.startsWith("[")) parsedExpected = JSON.parse(expectedText);
            else parsedExpected = { expected: expectedText };
          } catch {
            parsedExpected = { expected: expectedText };
          }
          const item = {
            id: body.id ? String(body.id).trim() : `${ds.name}-item-${String(ds.items.length + 1).padStart(2, "0")}`,
            datasetId: ds.id,
            datasetName: ds.name,
            projectId: project.id,
            status: "ACTIVE",
            input: parsedInput,
            expectedOutput: parsedExpected,
            metadata: {
              group: String(body.group || "自定义新增"),
              split: String(body.split || "regression"),
            },
            createdAt: new Date().toISOString(),
          };
          ds.items.unshift(item);
          ds.updatedAt = new Date().toISOString();
          sendJson(res, 200, { ok: true, item, itemCount: ds.items.length });
          return;
        }

        if (action === "create-evaluator" && method === "POST") {
          const body = await readJson(req);
          const name = String(body.name || "").trim();
          const prompt = String(body.prompt || "").trim();
          if (!name || !prompt) {
            sendJson(res, 400, { message: "评估器名称与裁判提示词不能为空" });
            return;
          }
          const rule = {
            id: store.randomId("eval"),
            name,
            category: String(body.category || "LLM 裁判"),
            scoreType: String(body.scoreType || "NUMERIC"),
            scoreRange: [0, 1],
            variables: ["input", "output", "expected_output"],
            description: String(body.description || "自定义自动评估规则"),
            prompt,
            scoreReasoningPrompt: "用不超过 80 字说明得分依据与扣分点。",
            targetModel: String(body.targetModel || "kimi-for-coding"),
            status: "ACTIVE",
            updatedAt: new Date().toISOString(),
          };
          project.evaluatorRules.unshift(rule);
          sendJson(res, 200, { ok: true, rule });
          return;
        }

        if (action === "toggle-evaluator" && method === "POST") {
          const body = await readJson(req);
          const target = project.evaluatorRules.find((r) => r.id === body.id);
          if (!target) {
            sendJson(res, 404, { message: "未找到该评估规则" });
            return;
          }
          target.status = target.status === "ACTIVE" ? "PAUSED" : "ACTIVE";
          target.updatedAt = new Date().toISOString();
          sendJson(res, 200, { ok: true, rule: target });
          return;
        }

        if (action === "review-queue-item" && method === "POST") {
          const body = await readJson(req);
          const qid = String(body.queueId || "");
          const itemId = String(body.itemId || "");
          const list = project.queueItemsByQueueId.get(qid) || [];
          const item = list.find((i) => i.id === itemId);
          if (!item) {
            sendJson(res, 404, { message: "未找到复核条目" });
            return;
          }
          item.status = body.status === "PENDING" ? "PENDING" : "COMPLETED";
          item.reviewerNote = String(body.note || "已确认 P0 红线阻断结论有效");
          item.completedAt = item.status === "COMPLETED" ? new Date().toISOString() : null;
          sendJson(res, 200, { ok: true, item });
          return;
        }
      }

      sendJson(res, 404, { error: "not_found", message: `Demo upstream route not found: ${pathname}` });
    } catch (err) {
      sendJson(res, err.httpStatus || 500, {
        error: "demo_upstream_error",
        message: err?.message || "Demo upstream internal error",
      });
    }
  });

  return { server, store };
}

export async function startDemoUpstream(options = {}) {
  const { server, store } = createDemoUpstreamServer(options);
  const host = options.host || "127.0.0.1";
  const port = options.port ?? 0;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  return {
    server,
    store,
    url: `http://${host}:${actualPort}`,
    port: actualPort,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}
