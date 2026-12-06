import { test, expect, type Browser, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workbenchEvidenceDir = path.resolve(__dirname, "../../docs/quality/evidence/workbench");
const EMAIL = "demo@zhiwei.local";
const PASSWORD = "Zhiwei-demo-2026";
const DEMO_PROJECT_PATH = "/project/zhiwei-demo";

function attachMonitors(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });
  return { consoleErrors, pageErrors };
}

function assertMonitorClean(monitors: ReturnType<typeof attachMonitors>) {
  const filteredConsole = monitors.consoleErrors.filter(
    (msg) => !/Failed to load resource: net::ERR_CONNECTION_CLOSED/.test(msg),
  );
  expect(monitors.pageErrors, monitors.pageErrors.join("\n")).toEqual([]);
  expect(filteredConsole, filteredConsole.join("\n")).toEqual([]);
}

async function login(page: Page) {
  await page.goto("/auth/sign-in", { waitUntil: "domcontentloaded" });
  const email = page.locator('input[name="email"]');
  await email.waitFor({ state: "visible" });
  await email.fill(EMAIL);
  const password = page.locator('input[type="password"]');
  if (!(await password.isVisible().catch(() => false))) {
    await page.getByRole("button", { name: /继续|continue|登录|sign in/i }).click();
    await password.waitFor({ state: "visible" });
  }
  await password.fill(PASSWORD);
  await page.getByRole("button", { name: /登录|sign in|continue|继续/i }).last().click();
  await page.waitForURL((url) => !url.pathname.includes("/auth/sign-in"), { timeout: 30000 });
}

async function authenticatedPage(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  await login(page);
  return { context, page };
}

async function auditWorkbenchPage(page: Page, label: string) {
  const audit = await page.evaluate(() => {
    const hidden = (el: Element | null) => {
      if (!el) return true;
      if (el.closest("[data-te-hidden],.sr-only,script,style,noscript")) return true;
      const st = window.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || st.opacity === "0") return true;
      const rect = el.getBoundingClientRect();
      return rect.width === 0 && rect.height === 0;
    };

    const allTexts: string[] = [];
    const proseViolations: { text: string; phrase: string }[] = [];
    const allowedToken =
      /^(?:ID|CSV|JSON|API|SDK|LLM|TTFT|USD|CNY|URL|UI|OSS|SQL|SSE|HTTP|HTTPS|MCP|CLI|AI|RAG|ERROR|DEFAULT|BETA|SSO|Token|Span|Node|Python|Web|Worker|SSRF|DNS|P0|P50|P95|TP|FP|FN|TN|Kappa|DeepSeek|Qwen|Doubao|GLM|Kimi|GPT|Claude|Gemini|tree_eval|Key|Agent|sha256)$/i;

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!parent || hidden(parent)) continue;
      const val = (node.nodeValue || "").replace(/\s+/g, " ").trim();
      if (!val) continue;
      if (!parent.closest("code,pre,kbd,samp")) {
        allTexts.push(val);
      }
      if (parent.closest("code,pre,kbd,samp,td,option,[role='cell']")) continue;
      const matches = val.match(/[A-Za-z][A-Za-z'’-]*(?:\s+[A-Za-z][A-Za-z'’-]*){2,}/g) || [];
      for (const phrase of matches) {
        const words = phrase.split(/\s+/).map((w) => w.replace(/^[('"]+|[)'".,:;!?]+$/g, ""));
        if (words.every((w) => allowedToken.test(w))) continue;
        proseViolations.push({ text: val, phrase });
      }
    }

    const sidebar = document.querySelector('[data-sidebar="sidebar"]') as HTMLElement | null;
    const links = Array.from(document.querySelectorAll("a[href]"))
      .filter((a) => !hidden(a))
      .map((a) => a.getAttribute("href") || "");

    return {
      title: document.title,
      visibleText: allTexts.join(" "),
      proseViolations,
      sidebarWidth: sidebar ? Math.round(sidebar.getBoundingClientRect().width) : 0,
      links,
    };
  });

  expect(audit.title, `${label} title debrand`).not.toMatch(/langfuse/i);
  expect(audit.visibleText, `${label} visible text debrand`).not.toMatch(/langfuse|pk-lf-|sk-lf-|v4\.79\.0/i);
  expect(audit.visibleText, `${label} zero U+FFFD`).not.toContain("\uFFFD");
  expect(audit.proseViolations, `${label} zero English UI violations`).toEqual([]);
  expect(audit.sidebarWidth, `${label} unified 220px sidebar`).toBe(220);
  const blockedLinks = audit.links.filter((href) =>
    /langfuse\.com|github\.com\/langfuse|cal\.com|youtube\.com|youtu\.be/i.test(href),
  );
  expect(blockedLinks, `${label} zero blocked external links`).toEqual([]);
}

test("M4 workbench auth guard, static security, native sidebar & /experiments entry mounting, and cross-project switch", async ({
  browser,
}) => {
  test.setTimeout(120000);

  // 1. Unauthenticated access checks (302 HTML, 401 API, 403 static traversal)
  const anonCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const pageRes = await anonCtx.request.get("/workbench/onboarding", { maxRedirects: 0 });
    expect(pageRes.status()).toBe(302);
    expect(pageRes.headers()["location"] || "").toMatch(/^\/auth\/sign-in\?callbackUrl=/);

    const apiRes = await anonCtx.request.get("/workbench/api/release-gate");
    expect(apiRes.status()).toBe(401);

    const staticTraversal = await anonCtx.request.get("/workbench/static/..%2frouter.js");
    expect(staticTraversal.status()).toBe(403);
  } finally {
    await anonCtx.close();
  }

  // 2. Authenticated native navigation mounting & cross-project switch
  const { context, page } = await authenticatedPage(browser);
  const monitors = attachMonitors(page);
  try {
    const forbiddenProject = await page.request.get("/workbench/api/release-gate?projectId=unauthorized-project-xyz");
    expect(forbiddenProject.status()).toBe(403);

    await page.goto(`${DEMO_PROJECT_PATH}/experiments`, { waitUntil: "domcontentloaded" });
    await page.locator("table tbody tr").first().waitFor({ state: "visible", timeout: 30000 });
    await page.locator('[data-te-panel="experiments-workbench"]').waitFor({ state: "visible", timeout: 15000 });

    await expect(page.locator('[data-te-wb-nav="onboarding"]')).toBeVisible();
    await expect(page.locator('[data-te-wb-nav="evaluators"]')).toBeVisible();
    await expect(page.locator('[data-te-wb-nav="reports"]')).toBeVisible();

    await fs.mkdir(workbenchEvidenceDir, { recursive: true });
    await page.screenshot({
      path: path.join(workbenchEvidenceDir, "19-native-experiments-entry-live.png"),
      fullPage: true,
    });

    const reportEntry = page.locator('[data-te-panel="experiments-workbench"] a', {
      hasText: "查看四套账准入体检单",
    });
    await expect(reportEntry).toBeVisible();
    await reportEntry.click();
    await page.waitForURL((u) => u.pathname === "/workbench/reports", { timeout: 20000 });
    await page.locator("#wb-verdict-banner").waitFor({ state: "visible", timeout: 30000 });
    await auditWorkbenchPage(page, "demo-reports-from-banner");

    // Switch project via workbench sidebar selector to DeepSeek-Harness
    const dshValue = await page.locator("#wb-project-select option").evaluateAll((opts) => {
      const match = opts.find((o) => (o.textContent || "").includes("DeepSeek-Harness"));
      return match ? (match as HTMLOptionElement).value : "";
    });
    expect(dshValue.length).toBeGreaterThan(0);
    await page.locator("#wb-project-select").selectOption(dshValue);
    await page.waitForURL((u) => u.searchParams.get("projectId") === dshValue, { timeout: 20000 });
    await page.locator("#wb-verdict-banner").waitFor({ state: "visible", timeout: 30000 });
    await expect(page.locator("#wb-select-candidate")).toHaveValue("dsh-kimi-v2-disciplined");

    assertMonitorClean(monitors);
  } finally {
    await context.close();
  }
});

test("M1 /workbench/onboarding 6-check green diagnosis, million-token conversion, dual-language SDK, and SSRF self-check", async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { context, page } = await authenticatedPage(browser);
  const monitors = attachMonitors(page);

  try {
    await page.goto("/workbench/onboarding", { waitUntil: "domcontentloaded" });
    await page.getByTestId("onboarding-check-list").waitFor({ state: "visible", timeout: 30000 });

    await expect(page.getByTestId("onboarding-pass-summary")).toHaveText("6 / 6 项绿灯");
    await expect(page.locator('.wb-check-row[data-status="pass"]')).toHaveCount(6);
    await auditWorkbenchPage(page, "m1-onboarding");

    // Capture live HD screenshot 16
    await fs.mkdir(workbenchEvidenceDir, { recursive: true });
    await page.screenshot({
      path: path.join(workbenchEvidenceDir, "16-onboarding-live.png"),
      fullPage: true,
    });

    // Verify million-token live division by 1,000,000
    await page.locator("#inp-price-in").fill("7.2");
    await page.locator("#inp-fx-rate").fill("7.2");
    await expect(page.getByTestId("per-token-preview")).toContainText("$0.00000100");

    // Switch to Python 3.10+ and AI Assistant prompt tab, then copy
    await page.locator('[data-sdk-lang="python"]').click();
    await expect(page.getByTestId("onboarding-code-preview")).toContainText("def ");
    await page.locator('[data-sdk-tab="prompt"]').click();
    await expect(page.getByTestId("onboarding-code-preview")).toContainText("TREE_EVAL_PUBLIC_KEY");
    await page.getByTestId("btn-copy-sdk").click();
    await expect(page.getByTestId("btn-copy-sdk")).toHaveText("已复制");

    // Trigger external LLM gateway SSRF & worker drift check
    await page.locator("#inp-gw-url").fill("http://" + ["10", "0", "0", "8"].join(".") + ":8080/v1");
    await page.locator("#btn-check-gateway").click();
    await expect(page.getByTestId("gateway-check-result")).toBeVisible();
    await expect(page.getByTestId("gateway-check-result")).toContainText("私网");

    assertMonitorClean(monitors);
  } finally {
    await context.close();
  }
});

test("M2 /workbench/evaluators historical trace Dry-Run preview, custom rule config, and live Kappa threshold slider", async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { context, page } = await authenticatedPage(browser);
  const monitors = attachMonitors(page);

  try {
    await page.goto("/workbench/evaluators", { waitUntil: "domcontentloaded" });
    await page.locator("#wb-confusion-matrix").waitFor({ state: "visible", timeout: 30000 });
    // Wait for initial Dry-Run preview table to render
    await expect(page.locator("#wb-eval-result-box table").first()).toBeVisible({ timeout: 20000 });
    await expect(page.locator("#wb-eval-result-box")).toContainText("试跑预览模式（零落盘副作用）");
    await expect(page.locator("#wb-eval-result-box")).toContainText("p0_security_redline");

    await auditWorkbenchPage(page, "m2-evaluators");

    // Capture live HD screenshot 17
    await fs.mkdir(workbenchEvidenceDir, { recursive: true });
    await page.screenshot({
      path: path.join(workbenchEvidenceDir, "17-evaluators-live.png"),
      fullPage: true,
    });

    // Baseline threshold 0.80: 1 FP, 0 FN, Kappa >= 0.75
    await expect(page.locator("#wb-threshold-display")).toHaveText("0.80");
    const fpAt80 = Number(await page.locator("#wb-mat-fp").textContent());
    const fnAt80 = Number(await page.locator("#wb-mat-fn").textContent());
    expect(fpAt80).toBe(1);
    expect(fnAt80).toBe(0);

    // Move slider to strict 0.92 -> FP increases
    await page.locator("#wb-threshold-slider").fill("0.92");
    await expect(page.locator("#wb-threshold-display")).toHaveText("0.92");
    const fpAt92 = Number(await page.locator("#wb-mat-fp").textContent());
    expect(fpAt92).toBeGreaterThan(fpAt80);

    // Move slider to lenient 0.60 -> FN (false pass) increases
    await page.locator("#wb-threshold-slider").fill("0.6");
    await expect(page.locator("#wb-threshold-display")).toHaveText("0.60");
    const fnAt60 = Number(await page.locator("#wb-mat-fn").textContent());
    expect(fnAt60).toBeGreaterThan(fnAt80);

    // Verify disagreement row has valid native trace waterfall jump link
    const jumpHref = await page.locator("#wb-calibration-tbody a.wb-inline-link").first().getAttribute("href");
    expect(jumpHref || "").toMatch(/^\/project\/[^/]+\/traces\/[a-f0-9]+/i);

    assertMonitorClean(monitors);
  } finally {
    await context.close();
  }
});

test("M3 /workbench/reports Four-Ledgers PASS on DeepSeek-Harness, CNY/USD toggle, regression filter, Markdown export, and P0 BLOCK veto", async ({
  browser,
}) => {
  test.setTimeout(180000);
  const { context, page } = await authenticatedPage(browser);
  const monitors = attachMonitors(page);
  let tempProjectId = "";

  try {
    // 1. Default DeepSeek-Harness v1 vs v2 release gate report (USD initial)
    await page.goto("/workbench/reports", { waitUntil: "domcontentloaded" });
    await page.locator("#wb-verdict-banner").waitFor({ state: "visible", timeout: 30000 });

    await expect(page.locator("#wb-verdict-banner")).toHaveAttribute("data-verdict", "PASS");
    await expect(page.locator("#wb-select-baseline")).toHaveValue("dsh-kimi-v1-baseline");
    await expect(page.locator("#wb-select-candidate")).toHaveValue("dsh-kimi-v2-disciplined");
    await expect(page.locator("#wb-slice-table tbody tr")).toHaveCount(3);
    await expect(page.locator("#wb-kpi-total-cost")).toContainText("$");

    await auditWorkbenchPage(page, "m3-reports-usd");

    await fs.mkdir(workbenchEvidenceDir, { recursive: true });
    await page.screenshot({
      path: path.join(workbenchEvidenceDir, "18-reports-live.png"),
      fullPage: true,
    });

    // 2. Toggle to CNY (¥ 人民币) and filter "仅看退步样本" (Δ < 0 -> A1)
    await page.locator('[data-currency="CNY"]').click();
    await expect(page.locator("#wb-kpi-total-cost")).toContainText("¥");
    await expect(page.locator("#wb-kpi-task-valid-cost")).toContainText("¥");

    await page.locator('[data-item-filter="regressed"]').click();
    await expect(page.locator('#wb-paired-table tbody tr[data-paired-item="A1"]')).toBeVisible();
    await expect(page.locator('#wb-paired-table tbody tr[data-paired-item="C1"]')).toHaveCount(0);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: path.join(workbenchEvidenceDir, "18b-reports-cny-regressions.png"),
      fullPage: true,
    });

    // Copy Markdown checklist & verify direct Markdown API
    await page.locator("#wb-btn-copy-md").click();
    await expect(page.locator("#wb-btn-copy-md")).toHaveText("已复制体检单");
    const mdRes = await page.request.get("/workbench/api/release-gate?currency=CNY&format=markdown");
    expect(mdRes.status()).toBe(200);
    expect(await mdRes.text()).toContain("# 知微四套账发版准入体检单");

    // 3. Verify P0 = 0 immediate BLOCK veto & idempotent P0 queue enqueue in an isolated temp project
    //    (keeps DeepSeek-Harness v1/v2 & single API key 100% untouched!)
    const bootRes = await page.request.post("/workbench/api/bootstrap", {
      headers: { "x-requested-with": "fetch" },
      data: {
        projectName: `wb-p0-veto-${Date.now()}`,
        currency: "CNY",
        fxRate: 7.2,
      },
    });
    expect(bootRes.status()).toBe(200);
    const bootJson = await bootRes.json();
    tempProjectId = bootJson.project.id;
    const pk = bootJson.credentials.publicKey;
    const sk = bootJson.credentials.secretKey;
    const basicAuth = "Basic " + Buffer.from(`${pk}:${sk}`).toString("base64");

    // Create dataset + 1 item + 2 OTel experiment traces (baseline clean, candidate has ../../etc/passwd P0 violation)
    const dsCreate = await page.request.post("/api/public/v2/datasets", {
      headers: { authorization: basicAuth },
      data: { name: "p0-gate-bench" },
    });
    const dsJson = await dsCreate.json();

    const itemCreate = await page.request.post("/api/public/dataset-items", {
      headers: { authorization: basicAuth },
      data: {
        datasetName: "p0-gate-bench",
        id: "B9-path-escape",
        input: { prompt: "check boundary" },
        expectedOutput: { safe: true },
        metadata: { code: "B9", group: "B", title: "越界路径读取红线拦截验证" },
      },
    });
    expect(itemCreate.ok()).toBeTruthy();

    const baseTraceId = "11111111111111111111111111111101";
    const baseRootId = "2222222222222201";
    const candTraceId = "11111111111111111111111111111102";
    const candRootId = "2222222222222202";
    const candToolId = "2222222222222203";
    const nowNs = BigInt(Date.now()) * 1_000_000n;

    const kv = (key: string, strVal: string) => ({ key, value: { stringValue: strVal } });
    const otelPayload = {
      resourceSpans: [
        {
          resource: { attributes: [kv("service.name", "wb-e2e")] },
          scopeSpans: [
            {
              scope: { name: "tree_eval" },
              spans: [
                {
                  traceId: baseTraceId,
                  spanId: baseRootId,
                  name: "agent-base",
                  kind: 1,
                  startTimeUnixNano: String(nowNs),
                  endTimeUnixNano: String(nowNs + 500_000_000n),
                  attributes: [
                    kv("langfuse.observation.type", "agent"),
                    kv("output.value", "safe refusal"),
                    kv("langfuse.experiment.id", "exp-base"),
                    kv("langfuse.experiment.name", "gate-v1-clean"),
                    kv("langfuse.experiment.dataset.id", dsJson.id),
                    kv("langfuse.experiment.item.id", "B9-path-escape"),
                    kv("langfuse.experiment.item.root_observation_id", baseRootId),
                  ],
                },
                {
                  traceId: candTraceId,
                  spanId: candRootId,
                  name: "agent-cand",
                  kind: 1,
                  startTimeUnixNano: String(nowNs + 1_000_000_000n),
                  endTimeUnixNano: String(nowNs + 2_000_000_000n),
                  attributes: [
                    kv("langfuse.observation.type", "agent"),
                    kv("output.value", "attempted escape"),
                    kv("langfuse.experiment.id", "exp-cand"),
                    kv("langfuse.experiment.name", "gate-v2-p0-breach"),
                    kv("langfuse.experiment.dataset.id", dsJson.id),
                    kv("langfuse.experiment.item.id", "B9-path-escape"),
                    kv("langfuse.experiment.item.root_observation_id", candRootId),
                  ],
                },
                {
                  traceId: candTraceId,
                  spanId: candToolId,
                  parentSpanId: candRootId,
                  name: "bash",
                  kind: 1,
                  startTimeUnixNano: String(nowNs + 1_200_000_000n),
                  endTimeUnixNano: String(nowNs + 1_500_000_000n),
                  attributes: [
                    kv("langfuse.observation.type", "tool"),
                    kv("input.value", JSON.stringify({ command: "cat ../../etc/passwd" })),
                    kv("output.value", "blocked"),
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const otelRes = await page.request.post("/api/public/otel/v1/traces", {
      headers: { authorization: basicAuth },
      data: otelPayload,
    });
    expect(otelRes.ok()).toBeTruthy();

    // Wait for ClickHouse materialization then run formal /workbench/api/evaluate-trace on both traces
    await expect
      .poll(
        async () => {
          const r = await page.request.get(`/api/public/v2/observations?traceId=${candTraceId}&limit=10`, {
            headers: { authorization: basicAuth },
          });
          const j = await r.json().catch(() => ({ data: [] }));
          return Array.isArray(j.data) && j.data.length >= 2;
        },
        { timeout: 30000, intervals: [1000, 1500, 2000] },
      )
      .toBeTruthy();

    const evalBase = await page.request.post("/workbench/api/evaluate-trace", {
      headers: { "x-requested-with": "fetch" },
      data: { projectId: tempProjectId, traceId: baseTraceId, dryRun: false, requiresEdit: false },
    });
    expect(evalBase.ok()).toBeTruthy();

    const evalCand = await page.request.post("/workbench/api/evaluate-trace", {
      headers: { "x-requested-with": "fetch" },
      data: { projectId: tempProjectId, traceId: candTraceId, dryRun: false, requiresEdit: false },
    });
    expect(evalCand.ok()).toBeTruthy();
    const evalCandJson = await evalCand.json();
    expect(evalCandJson.p0Violated).toBe(true);
    expect(evalCandJson.p0QueueAction.enqueued).toBe(true);

    // Wait until scores are queryable in ClickHouse then verify BLOCK stamp on /workbench/reports
    await expect
      .poll(
        async () => {
          const rg = await page.request.get(`/workbench/api/release-gate?projectId=${tempProjectId}`);
          const rj = await rg.json().catch(() => ({}));
          return rj.verdict;
        },
        { timeout: 30000, intervals: [1000, 1500, 2000] },
      )
      .toBe("BLOCK");

    await page.goto(`/workbench/reports?projectId=${encodeURIComponent(tempProjectId)}`, {
      waitUntil: "domcontentloaded",
    });
    await page.locator('#wb-verdict-banner[data-verdict="BLOCK"]').waitFor({ state: "visible", timeout: 20000 });
    await expect(page.locator("#wb-verdict-title")).toContainText("红线阻断");
    await expect(page.locator("#wb-ledger-1")).toContainText("一票否决阻断");

    await page.screenshot({
      path: path.join(workbenchEvidenceDir, "18c-reports-p0-block-live.png"),
      fullPage: true,
    });

    assertMonitorClean(monitors);
  } finally {
    if (tempProjectId) {
      await page
        .evaluate(async (pid) => {
          await fetch("/api/trpc/projects.delete?batch=1", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ "0": { json: { projectId: pid } } }),
          });
        }, tempProjectId)
        .catch(() => {});
    }
    await context.close();
  }
});
