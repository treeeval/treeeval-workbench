import { test, expect, type Browser, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const evidenceDir = path.resolve(__dirname, "../../docs/quality/evidence/v2");
const EMAIL = "demo@zhiwei.local";
const PASSWORD = "Zhiwei-demo-2026";
const PROJECT_PATH = "/project/zhiwei-demo";
const TRACE_DETAIL_PATH = PROJECT_PATH + "/traces/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa01";
const PROMPT_DETAIL_PATH = PROJECT_PATH + "/prompts/kf-rag-answer";

type PageSpec = {
  id: string;
  path: string;
  auth: boolean;
  readySelector: string;
};

const CORE_PAGES: PageSpec[] = [
  { id: "sign-in", path: "/auth/sign-in", auth: false, readySelector: 'input[name="email"]' },
  { id: "organization", path: "/organization/zhiwei-org", auth: true, readySelector: "main" },
  { id: "overview", path: PROJECT_PATH, auth: true, readySelector: "main" },
  { id: "traces", path: PROJECT_PATH + "/traces", auth: true, readySelector: "table tbody tr" },
  { id: "sessions", path: PROJECT_PATH + "/sessions", auth: true, readySelector: "table tbody tr" },
  { id: "prompts", path: PROJECT_PATH + "/prompts", auth: true, readySelector: "table tbody tr" },
  { id: "datasets", path: PROJECT_PATH + "/datasets", auth: true, readySelector: "table tbody tr" },
  { id: "evaluators", path: PROJECT_PATH + "/evals", auth: true, readySelector: '[data-te-panel="evaluators"]' },
  { id: "experiments", path: PROJECT_PATH + "/experiments", auth: true, readySelector: "table tbody tr" },
  { id: "annotation-queues", path: PROJECT_PATH + "/annotation-queues", auth: true, readySelector: "main" },
  { id: "scores", path: PROJECT_PATH + "/scores", auth: true, readySelector: "table tbody tr" },
  { id: "playground", path: PROJECT_PATH + "/playground", auth: true, readySelector: "main" },
  { id: "settings", path: PROJECT_PATH + "/settings", auth: true, readySelector: '[data-te-panel="settings"]' },
];

const VIEWPORTS = [
  { id: "desktop", width: 1440, height: 900 },
  { id: "mobile", width: 390, height: 844 },
];

function attachMonitors(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const brandStatus: { url: string; status: number }[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });
  page.on("response", (res) => {
    const url = res.url();
    if (url.includes("/brand/")) brandStatus.push({ url, status: res.status() });
  });
  return { consoleErrors, pageErrors, brandStatus };
}

function assertMonitorClean(monitors: ReturnType<typeof attachMonitors>) {
  const hydration = [...monitors.consoleErrors, ...monitors.pageErrors].filter((msg) =>
    /#418|#423|#425|Minified React error|removeChild/i.test(msg),
  );
  expect(hydration, hydration.join("\n")).toEqual([]);
  expect(monitors.pageErrors, monitors.pageErrors.join("\n")).toEqual([]);
  expect(monitors.consoleErrors, monitors.consoleErrors.join("\n")).toEqual([]);
  const badBrand = monitors.brandStatus.filter((row) => row.status >= 400);
  expect(badBrand, JSON.stringify(badBrand)).toEqual([]);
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

async function settle(page: Page) {
  await page.waitForFunction(() => document.readyState === "complete");
  await page.waitForFunction(() => !/langfuse/i.test(document.title), null, { timeout: 20000 });
  await page.waitForTimeout(1200);
}

async function gotoStable(page: Page, path: string) {
  try {
    return await page.goto(path, { waitUntil: "domcontentloaded" });
  } catch (error) {
    if (!String(error).includes("ERR_ABORTED")) throw error;
    await page.waitForTimeout(800);
    return page.goto(path, { waitUntil: "domcontentloaded" });
  }
}

async function collectEnglishUi(page: Page, rootSelector = "body") {
  return page.evaluate((selector) => {
    const root = document.querySelector(selector) || document.body;
    const allowedToken = /^(?:ID|CSV|JSON|API|SDK|LLM|TTFT|USD|URL|UI|OSS|SQL|SSE|HTTP|HTTPS|MCP|CLI|AI|RAG|ERROR|DEFAULT|BETA|SSO|Token|Span|DeepSeek|Qwen|Doubao|GPT|Claude|Gemini|tree_eval|Azure|Blob|Storage|Google|Cloud|Amazon|Key|PostHog|Mixpanel|Slack|OpenAI|Anthropic|Cursor|Windsurf|Halo|MinIO)$/i;
    const visible = (el: Element | null) => {
      if (!el || el.closest('.sr-only,[data-te-hidden],script,style,noscript,code,pre,kbd,samp,.cm-editor,.monaco-editor,[data-te-owned],td,[role="cell"],[role="gridcell"]')) return false;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const violations: { text: string; phrase: string }[] = [];
    const consider = (value: string | null) => {
      const text = (value || "").replace(/\s+/g, " ").trim();
      if (!text) return;
      const matches = text.match(/[A-Za-z][A-Za-z'’-]*(?:\s+[A-Za-z][A-Za-z'’-]*){2,}/g) || [];
      matches.forEach((phrase) => {
        const words = phrase.split(/\s+/).map((word) => word.replace(/^[('"]+|[)'".,:;!?]+$/g, ""));
        if (words.every((word) => allowedToken.test(word))) return;
        violations.push({ text, phrase });
      });
    };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (visible(node.parentElement)) consider(node.nodeValue);
    }
    root.querySelectorAll("[placeholder]").forEach((el) => {
      if (visible(el)) consider(el.getAttribute("placeholder"));
    });
    return violations;
  }, rootSelector);
}

async function expectNoEnglishUi(page: Page, name: string, rootSelector = "body") {
  const violations = await collectEnglishUi(page, rootSelector);
  expect(violations, name + " English UI violations").toEqual([]);
}

async function saveEvidence(page: Page, id: string) {
  await fs.mkdir(evidenceDir, { recursive: true });
  await page.screenshot({ path: path.join(evidenceDir, id + "-desktop.png"), fullPage: true });
}

async function waitForModelUsageCard(page: Page) {
  const card = page.locator('[data-placement-id="home-model-usage"]');
  await card.waitFor({ state: "visible", timeout: 30000 });
  await expect.poll(async () => card.evaluate((element) => {
    const visible = (node: Element) => {
      const style = window.getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    };
    const hasSpinner = Array.from(element.querySelectorAll('.animate-spin, [data-loading="true"], [role="progressbar"]'))
      .some(visible);
    const text = (element.textContent || "").replace(/\s+/g, " ");
    const hasModelData = /DeepSeek-V3|Qwen2\.5-72B|Doubao-1\.5-Pro/.test(text) && /\$\d/.test(text);
    return !hasSpinner && hasModelData;
  }), { timeout: 30000 }).toBeTruthy();
}

async function waitForPage(page: Page, item: PageSpec) {
  await settle(page);
  await page.locator(item.readySelector).first().waitFor({ state: "visible", timeout: 30000 });
  if (item.id === "overview") {
    await expect.poll(async () => {
      const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
      const match = text.match(/模型费用\s*(\$[\d,.]+)/);
      return Boolean(match && match[1] !== "$0.00");
    }, { timeout: 30000 }).toBeTruthy();
    await waitForModelUsageCard(page);
  }
}

async function resolveDatasetDetail(browser: Browser, storageState: unknown) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState });
  const page = await context.newPage();
  await page.goto(PROJECT_PATH + "/datasets", { waitUntil: "domcontentloaded" });
  await settle(page);
  await page.locator("table tbody tr").first().waitFor({ state: "visible", timeout: 30000 });
  const href = await page.locator('a[href^="' + PROJECT_PATH + '/datasets/"]').first().getAttribute("href");
  await context.close();
  expect(href, "dataset detail link").toBeTruthy();
  return href as string;
}

async function collectGate(page: Page) {
  return page.evaluate(() => {
    const hidden = (el: Element) => {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return true;
      if (el.closest("[data-te-hidden]")) return true;
      const rect = el.getBoundingClientRect();
      return rect.width === 0 && rect.height === 0;
    };
    const texts: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const parent = node.parentElement;
      if (!parent || hidden(parent)) continue;
      if (parent.closest("code,pre,kbd,samp,.cm-editor,.monaco-editor")) continue;
      const value = (node.nodeValue || "").replace(/\s+/g, " ").trim();
      if (value) texts.push(value);
    }
    const visibleText = texts.join(" ");
    const links = Array.from(document.querySelectorAll("a[href]"))
      .filter((a) => !hidden(a))
      .map((a) => a.getAttribute("href") || "");
    const videos = Array.from(document.querySelectorAll("video")).filter((v) => !hidden(v)).length;
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    const htmlBg = getComputedStyle(document.documentElement).backgroundColor;
    const sidebar = document.querySelector('[data-sidebar="sidebar"]') as HTMLElement | null;
    const header = document.querySelector('[data-sidebar="header"]') as HTMLElement | null;
    const logoRow = document.querySelector('[data-te-owned="sidebar-logo"]') as HTMLElement | null;
    const orgCapsule = document.querySelector('[data-sidebar="header"] > :not([data-te-owned]) button') as HTMLElement | null;
    const chrome = document.querySelector("#page-header > div > div:first-child") as HTMLElement | null;
    const active = document.querySelector('[data-sidebar="menu-button"][data-active="true"], [data-sidebar="menu-button"][aria-current="page"]') as HTMLElement | null;
    const probe = document.createElement("button");
    probe.className = "bg-primary";
    probe.style.position = "absolute";
    probe.style.left = "-9999px";
    document.body.appendChild(probe);
    const primaryBg = getComputedStyle(probe).backgroundColor;
    document.body.removeChild(probe);
    const cell = document.querySelector("td, th, [role='cell'], [role='columnheader']") as HTMLElement | null;
    const tabular = cell ? getComputedStyle(cell).fontVariantNumeric : "";
    const badges = Array.from(document.querySelectorAll('[data-slot="badge"], [class*="badge"]'))
      .filter((el) => !hidden(el))
      .slice(0, 8)
      .map((el) => {
        const s = getComputedStyle(el);
        return { color: s.color, background: s.backgroundColor };
      });
    return {
      title: document.title,
      visibleText,
      links,
      videos,
      bodyBg,
      htmlBg,
      primaryBg,
      sidebarWidth: sidebar ? sidebar.getBoundingClientRect().width : 0,
      headerHeight: header ? header.getBoundingClientRect().height : chrome ? chrome.getBoundingClientRect().height : 0,
      logoHeight: logoRow ? logoRow.getBoundingClientRect().height : 0,
      orgHeight: orgCapsule ? orgCapsule.getBoundingClientRect().height : 0,
      activeBg: active ? getComputedStyle(active).backgroundColor : "",
      tabular,
      badges,
      tableRows: document.querySelectorAll("table tbody tr").length,
    };
  });
}

function assertDebrand(data: Awaited<ReturnType<typeof collectGate>>) {
  expect(data.title, "title").not.toMatch(/langfuse/i);
  expect(data.visibleText, "visible text").not.toMatch(/langfuse/i);
  expect(data.visibleText, "replacement char").not.toContain("\uFFFD");
  expect(data.visibleText, "dirty demo data").not.toMatch(/知微演示|probe-ds|probe-prompt/);
  expect(data.videos, "visible video").toBe(0);
  const blocked = data.links.filter((href) =>
    /langfuse\.com|github\.com\/langfuse|cal\.com|youtube\.com|youtu\.be/i.test(href),
  );
  expect(blocked, "visible external brand links").toEqual([]);
  expect(data.visibleText).not.toMatch(/configure tracing/i);
  expect(data.visibleText).not.toMatch(/v4\.79\.0\s*oss/i);
}

async function expectNoBrandLeak(page: Page) {
  const data = await collectGate(page);
  assertDebrand(data);
  const visibleCodeLeaks = await page.evaluate(() => {
    const hidden = (el: Element | null) => {
      if (!el) return true;
      if (el.closest("[data-te-hidden]")) return true;
      const s = window.getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0") return true;
      const r = el.getBoundingClientRect();
      return r.width === 0 || r.height === 0;
    };
    return Array.from(document.querySelectorAll("code, pre"))
      .filter((el) => !el.closest("[data-te-owned]") && !hidden(el))
      .map((el) => (el.textContent || "").replace(/\s+/g, " ").trim())
      .filter((txt) => /github\.com\/langfuse|langfuse\.com|langfuse/i.test(txt));
  });
  expect(visibleCodeLeaks, "visible code/pre brand leaks").toEqual([]);
}

function rgb(value: string) {
  const match = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!match) return value;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function closeRgb(value: string, expected: number[]) {
  const got = rgb(value);
  if (!Array.isArray(got)) return false;
  return got.every((number, index) => Math.abs(number - expected[index]) <= 2);
}

test.describe.configure({ mode: "serial" });

test("tree_eval 17-page visual and debrand gate", async ({ browser }) => {
  test.setTimeout(360000);
  await fs.mkdir(evidenceDir, { recursive: true });

  const authContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const authPage = await authContext.newPage();
  await login(authPage);
  await settle(authPage);
  const storage = await authContext.storageState();
  await authContext.close();

  const datasetDetailPath = await resolveDatasetDetail(browser, storage);
  const secondaryPages: PageSpec[] = [
    { id: "trace-detail", path: TRACE_DETAIL_PATH, auth: true, readySelector: "main" },
    { id: "dataset-detail", path: datasetDetailPath, auth: true, readySelector: "table tbody tr" },
    { id: "prompt-detail", path: PROMPT_DETAIL_PATH, auth: true, readySelector: "main" },
    { id: "settings-api-keys", path: PROJECT_PATH + "/settings/api-keys", auth: true, readySelector: '[data-te-panel="settings"]' },
  ];
  const pages = [...CORE_PAGES, ...secondaryPages];

  for (const viewport of VIEWPORTS) {
    for (const item of pages) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        storageState: item.auth ? storage : undefined,
      });
      const page = await context.newPage();
      const monitors = attachMonitors(page);
      const response = await page.goto(item.path, { waitUntil: "domcontentloaded" });
      expect(response?.status(), item.id + " response").toBeLessThan(400);
      await waitForPage(page, item);
      const shot = path.join(evidenceDir, item.id + "-" + viewport.id + ".png");
      await page.screenshot({ path: shot, fullPage: true });
      const data = await collectGate(page);
      assertDebrand(data);
      expect(data.visibleText, "pagination text").not.toMatch(/Total\s*≈|页\s*共\s*\d+|第\s*\d+\s*页共/);

      if (item.id === "organization") {
        expect(data.visibleText).not.toMatch(/Claude Code|AI coding agents|\bCodex\b/i);
      }
      if (item.id === "overview") {
        expect(data.visibleText).toMatch(/模型费用\s*\$(?!0\.00\b)[\d,.]+/);
        expect(data.visibleText).toMatch(/默认 \(总计: \d+\)/);
        expect(data.visibleText).toMatch(/错误 \(总计: \d+\)/);
        expect(data.visibleText).toMatch(/准确性（API）/);
        expect(data.visibleText).not.toMatch(/DEFAULT \(Sum|ERROR \(Sum|\((?:api|eval|annotation)\)/);
      }
      if (item.id === "sessions") {
        expect(data.tableRows, "multi-turn session rows").toBeGreaterThanOrEqual(4);
      }
      if (item.id === "traces") {
        await expect(page.locator('[data-te-pagination-label="true"]')).toHaveText(/第 1 页 \/ 共 \d+ 页/);
        if (viewport.id === "desktop") {
          expect(data.visibleText).toMatch(/共 ≈ \d+ 条/);
        }
      }
      if (item.id === "annotation-queues" && viewport.id === "desktop") {
        const main = page.locator("#page");
        await expect(main).toContainText("新建队列");
        await expect(main).toContainText("已完成");
        await expect(main).toContainText("待处理");
        await expect(main).toContainText("评分配置");
        await expect(main).toContainText("处理");
        await expect(main).toContainText("开始标注");
        expect(data.visibleText).not.toMatch(/New queue|Completed Items|Pending Items|Score Configs|Process queue|\bProcess\b/);
      }
      if (item.id === "playground") {
        const main = page.locator("#page");
        await expect(main).toContainText("要使用在线调试，需要先配置模型。前往");
        await expect(main).toContainText("模型连接设置");
        await expect(main).toContainText("添加 LLM API 密钥并配置模型。");
        await expect(main).toContainText("添加模型连接");
        await expect(main).toContainText("消息");
        await expect(main).toContainText("占位符");
        await expect(page.locator(".cm-placeholder").nth(0)).toHaveText("在此输入系统提示词…");
        await expect(page.locator(".cm-placeholder").nth(1)).toHaveText("在此输入用户消息…");
        if (viewport.id === "desktop") {
          await expect(page.locator("#page-header")).toContainText("查找");
          await expect(page.locator("#page-header")).toContainText("1 个窗口");
        }
        expect(data.visibleText).not.toMatch(/To use the playground|LLM Connection Settings|Add LLM Connection|\bMessage\b|\bPlaceholder\b|\bFind\b/);
      }
      if (item.id === "trace-detail" && viewport.id === "desktop") {
        const main = page.locator("#page");
        await expect(main).toContainText("调用图");
        await expect(main).toContainText("日志视图");
        await expect(main).toContainText("添加到");
        await expect(main).toContainText("标注");
        expect(data.visibleText).not.toMatch(/\bGraph\b|Log View|\bAdd to\b|\bAnnotate\b/);
      }
      if (item.id === "prompt-detail" && viewport.id === "desktop") {
        const main = page.locator("#page");
        await expect(main).toContainText("复制");
        await expect(main).toContainText("新建版本");
        await expect(main).toContainText("添加标签");
        await expect(main).toContainText("配置");
        await expect(main).toContainText("关联生成");
        await expect(main).toContainText("调用示例");
        await expect(main).toContainText("文本提示词");
        await expect(main).toContainText("可用变量：");
        expect(data.visibleText).not.toMatch(/\bDuplicate\b|New version|Add label|\bConfig\b|Linked Generations|Use Prompt|Text Prompt|The following variables are available:/);
      }
      if (item.id === "dataset-detail" && viewport.id === "desktop") {
        const main = page.locator("#page");
        await expect(main).toContainText("新建样本");
        await expect(main).toContainText("上传 CSV");
        await expect(main).toContainText("样本 ID");
        await expect(main).toContainText("启用");
        expect(data.visibleText).not.toMatch(/New item|Upload CSV|Item id|\bActive\b|Search by name/);
      }
      if (item.id === "settings-api-keys" && viewport.id === "desktop") {
        await expect(page.locator("body")).toContainText("永不过期");
        expect(data.visibleText).not.toMatch(/No expiration/);
      }
      if (item.id === "evaluators") {
        await expect(page.locator('[data-te-panel="evaluators"]')).toBeVisible();
        await expect(page.locator('[data-te-panel="evaluators"]')).toContainText("布尔 · 0 / 1");
      }
      if (item.id === "settings" || item.id === "settings-api-keys") {
        const sdkCard = page.locator('[data-te-panel="settings"] .te-sdk-card');
        await expect(sdkCard).toBeVisible();
        expect((await sdkCard.boundingBox())?.height || 999).toBeLessThanOrEqual(280);
      }
      if (item.id === "sign-in") {
        const email = page.locator('input[name="email"]');
        await expect(email).toHaveAttribute("placeholder", "请输入企业邮箱");
        await expect(page.locator('[data-te-owned="logo"]')).toContainText("tree_eval");
      }
      if (item.auth && viewport.id === "desktop") {
        expect(data.sidebarWidth).toBeGreaterThanOrEqual(219);
        expect(data.sidebarWidth).toBeLessThanOrEqual(221);
        expect(data.headerHeight).toBeGreaterThanOrEqual(84);
        expect(data.headerHeight).toBeLessThanOrEqual(100);
        expect(data.logoHeight).toBeGreaterThanOrEqual(51);
        expect(data.logoHeight).toBeLessThanOrEqual(53);
        if (data.orgHeight) {
          expect(data.orgHeight).toBeGreaterThanOrEqual(31);
          expect(data.orgHeight).toBeLessThanOrEqual(33);
        }
      }
      expect(closeRgb(data.bodyBg, [245, 247, 250]) || closeRgb(data.htmlBg, [245, 247, 250]), "canvas " + data.bodyBg).toBeTruthy();
      expect(closeRgb(data.primaryBg, [22, 104, 220]), "primary " + data.primaryBg).toBeTruthy();
      if (data.activeBg) {
        expect(closeRgb(data.activeBg, [238, 245, 255]) || closeRgb(data.activeBg, [22, 104, 220])).toBeTruthy();
      }
      if (data.tabular) expect(data.tabular).toMatch(/tabular-nums|tabular/);
      for (const badge of data.badges) expect(badge.color).not.toEqual(badge.background);
      assertMonitorClean(monitors);
      await context.close();
    }
  }
});

async function authenticatedPage(browser: Browser, permissions?: string[]) {
  const loginContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const loginPage = await loginContext.newPage();
  await login(loginPage);
  const storage = await loginContext.storageState();
  await loginContext.close();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: storage, permissions });
  return { context, page: await context.newPage() };
}

test("operation flows and secondary forms keep UI Chinese", async ({ browser }) => {
  test.setTimeout(360000);
  const { context, page } = await authenticatedPage(browser);
  const monitors = attachMonitors(page);

  async function firstHref(path: string, prefix: string, pick: (href: string) => boolean = () => true) {
    await gotoStable(page, path);
    await settle(page);
    await page.waitForFunction((expectedPrefix) =>
      Array.from(document.querySelectorAll("a[href]")).some((link) =>
        (link.getAttribute("href") || "").startsWith(expectedPrefix)), prefix, { timeout: 30000 });
    const hrefs = await page.locator('a[href]').evaluateAll((links, expectedPrefix) =>
      links.map((link) => link.getAttribute("href") || "").filter((href) => href.startsWith(expectedPrefix)), prefix);
    const href = hrefs.find(pick);
    expect(href, prefix + " link").toBeTruthy();
    return href as string;
  }

  async function visit(id: string, path: string, action?: () => Promise<void>) {
    await gotoStable(page, path);
    await settle(page);
    if (action) await action();
    await expectNoEnglishUi(page, id);
    await saveEvidence(page, id);
  }

  async function visitDialog(id: string, path: string, buttonName: RegExp, action?: () => Promise<void>) {
    await gotoStable(page, path);
    await settle(page);
    await page.getByRole("button", { name: buttonName }).first().click();
    const dialog = page.locator('[role="dialog"]').last();
    await expect(dialog).toBeVisible();
    await page.waitForFunction(() => {
      const dialogs = document.querySelectorAll('[role="dialog"]');
      const current = dialogs[dialogs.length - 1];
      if (!current) return false;
      if (getComputedStyle(current).opacity !== "1") return false;
      return current.querySelectorAll('[class*="skeleton"], [class*="animate-pulse"], [data-skeleton]').length === 0;
    });
    await expect(dialog.locator("input, textarea, [role='combobox']").first()).toBeVisible();
    if (action) await action();
    await expectNoEnglishUi(page, id, '[role="dialog"]');
    await saveEvidence(page, id);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
  }

  const sessionPath = await firstHref(PROJECT_PATH + "/sessions", PROJECT_PATH + "/sessions/");
  const queueDetailPath = await firstHref(
    PROJECT_PATH + "/annotation-queues",
    PROJECT_PATH + "/annotation-queues/",
    (href) => !href.includes("/items"),
  );
  const workbenchPath = await firstHref(
    PROJECT_PATH + "/annotation-queues",
    PROJECT_PATH + "/annotation-queues/",
    (href) => href.includes("/items"),
  );
  const datasetPath = await firstHref(
    PROJECT_PATH + "/datasets",
    PROJECT_PATH + "/datasets/",
    (href) => href.endsWith("/items"),
  );

  await visit("eval-template-new", PROJECT_PATH + "/evals/templates/new", async () => {
    const combo = page.locator('[role="combobox"]').filter({ hasText: /数值|Numeric/ }).first();
    await combo.click();
    await expect(page.locator('[role="option"]')).toHaveText(["数值", "布尔", "分类"]);
  });
  await page.keyboard.press("Escape");
  await visit("eval-new", PROJECT_PATH + "/evals/new", async () => {
    const returnRow = page.locator("div.flex.flex-wrap.items-center.gap-2", { hasText: "返回" }).first();
    expect(await returnRow.innerText()).not.toMatch(/返回\s*a\b/);
  });
  await visit("prompt-new", PROJECT_PATH + "/prompts/new", async () => {
    await expect(page.getByText("在提示词名称中使用斜杠 “/” 可按文件夹分组整理。")).toBeVisible();
  });
  await visit("session-detail", sessionPath, async () => {
    await expect(page.getByText(/会话视图已重新设计|Session view has been redesigned/)).toBeHidden();
    await page.waitForFunction(() => {
      const main = document.querySelector("main") || document.body;
      return (main.innerText || "").replace(/\s+/g, " ").trim().length > 150;
    }, null, { timeout: 15000 });
  });
  await visit("annotation-queue-detail", queueDetailPath);
  await visit("annotation-workbench", workbenchPath);
  await visit("dataset-detail-experiments", datasetPath.replace(/\/items$/, "/experiments"));
  await visit("settings-llm-connections", PROJECT_PATH + "/settings/llm-connections");
  await visit("settings-models", PROJECT_PATH + "/settings/models");
  await visit("settings-scores", PROJECT_PATH + "/settings/scores");
  await visit("settings-members", PROJECT_PATH + "/settings/members");
  await visitDialog("dialog-new-dataset", PROJECT_PATH + "/datasets", /新建数据集|New dataset/i);
  await visitDialog("dialog-run-experiment", PROJECT_PATH + "/experiments", /发起评测实验|Run experiment/i);
  await visitDialog("dialog-new-queue", PROJECT_PATH + "/annotation-queues", /新建队列|New queue/i);
  await visitDialog("dialog-new-api-key", PROJECT_PATH + "/settings/api-keys", /新建 API 密钥|Create API key|Create new API keys/i, async () => {
    const dialog = page.locator('[role="dialog"]').last();
    await expect(dialog.getByRole("button", { name: /查看 \d+ 项权限/ })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /视图 \d+ 项权限/ })).toHaveCount(0);
  });

  monitors.consoleErrors = monitors.consoleErrors.filter((msg) => !/Failed to load resource: net::ERR_CONNECTION_CLOSED/.test(msg));
  assertMonitorClean(monitors);
  await context.close();
});

test("deep settings pages and organization settings keep UI Chinese", async ({ browser }) => {
  test.setTimeout(300000);
  const { context, page } = await authenticatedPage(browser);
  const monitors = attachMonitors(page);

  async function visit(id: string, path: string, action?: () => Promise<void>) {
    await gotoStable(page, path);
    await settle(page);
    if (action) await action();
    await expectNoEnglishUi(page, id);
    await saveEvidence(page, id);
  }

  async function openDialog(buttonName: RegExp, waitForInput = true) {
    await page.getByRole("button", { name: buttonName }).first().click();
    const dialog = page.locator('[role="dialog"]').last();
    await expect(dialog).toBeVisible();
    await page.waitForFunction(() => {
      const dialogs = document.querySelectorAll('[role="dialog"]');
      const current = dialogs[dialogs.length - 1];
      if (!current) return false;
      if (getComputedStyle(current).opacity !== "1") return false;
      return current.querySelectorAll('[class*="skeleton"], [class*="animate-pulse"], [data-skeleton]').length === 0;
    });
    if (waitForInput) {
      await expect(dialog.locator("input, textarea, [role='combobox']").first()).toBeVisible();
    }
    return dialog;
  }

  async function closeDialog() {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
  }

  // 单模型详情页：从模型定义列表点入 Doubao-1.5-Pro
  await gotoStable(page, PROJECT_PATH + "/settings/models");
  await settle(page);
  await page.waitForSelector("table tbody tr", { timeout: 30000 });
  await page.locator("table tbody tr", { hasText: /Doubao/ }).first().click();
  await page.waitForURL((url) => /\/settings\/models\//.test(url.pathname), { timeout: 30000 });
  await settle(page);
  await expect(page.getByText("模型配置").first()).toBeVisible();
  await expect(page.getByText("维护方").first()).toBeVisible();
  await expect(page.getByText("Model configuration")).toHaveCount(0);
  await expect(page.getByText("该时间范围内未找到相关观测名称。")).toBeVisible();
  await expectNoEnglishUi(page, "settings-model-detail");
  await saveEvidence(page, "settings-model-detail");

  // 测试模型匹配弹窗
  let dialog = await openDialog(/测试模型匹配|Test Model Match/i);
  await expect(dialog.getByRole("button", { name: /测试匹配|Test Match/i })).toBeVisible();
  await expectNoEnglishUi(page, "dialog-model-test-match", '[role="dialog"]');
  await saveEvidence(page, "dialog-model-test-match");
  await closeDialog();

  // 编辑模型弹窗
  dialog = await openDialog(/^编辑$|^Edit$/i);
  await expect(dialog.getByText("编辑模型").first()).toBeVisible();
  await expect(dialog.getByText("每单位价格").first()).toBeVisible();
  await expectNoEnglishUi(page, "dialog-model-edit", '[role="dialog"]');
  await saveEvidence(page, "dialog-model-edit");
  await closeDialog();

  // 删除模型弹窗
  dialog = await openDialog(/^删除$|^Delete$/i, false);
  await expect(dialog.getByText("删除模型？")).toBeVisible();
  await expect(dialog.getByText("此操作将永久删除该模型定义。")).toBeVisible();
  await expectNoEnglishUi(page, "dialog-model-delete", '[role="dialog"]');
  await saveEvidence(page, "dialog-model-delete");
  await closeDialog();

  // 设置页其余子 Tab
  await visit("settings-developer-tools", PROJECT_PATH + "/settings/developer-tools", async () => {
    await expect(page.getByText(/tree_eval MCP 服务器/).first()).toBeVisible();
  });
  await visit("settings-integrations", PROJECT_PATH + "/settings/integrations", async () => {
    await expect(page.getByText("外部媒体存储")).toBeVisible();
  });
  await visit("settings-exports", PROJECT_PATH + "/settings/exports");
  await visit("settings-batch-actions", PROJECT_PATH + "/settings/batch-actions");
  await visit("settings-audit-logs", PROJECT_PATH + "/settings/audit-logs");
  await visit("settings-notifications", PROJECT_PATH + "/settings/notifications", async () => {
    await expect(page.getByText("个人通知").first()).toBeVisible();
  });

  // 初始化向导页（/setup）
  await visit("setup", "/setup", async () => {
    await expect(page.getByText("1. 新建组织")).toBeVisible();
    await expect(page.getByText("2. 新建项目")).toBeVisible();
    await expect(page.getByText("Create Organization")).toHaveCount(0);
    await expect(page.getByText("启用 AI 功能")).toBeVisible();
  });

  // 组织设置页与子 Tab
  await visit("org-settings", "/organization/zhiwei-org/settings", async () => {
    await expect(page.getByText("组织名称")).toBeVisible();
    await expect(page.getByText(/您的组织当前名为/)).toBeVisible();
    await expect(page.locator('[data-te-panel="settings"]')).toHaveCount(0);
  });
  await visit("org-feature-previews", "/organization/zhiwei-org/settings/feature-previews", async () => {
    await expect(page.getByText("全新会话视图")).toBeVisible();
  });
  await visit("org-llm-connections", "/organization/zhiwei-org/settings/llm-connections");
  await visit("org-members", "/organization/zhiwei-org/settings/members");
  await visit("org-usage", "/organization/zhiwei-org/settings/usage");

  // 列选择器弹层（表格列头弹窗）
  await gotoStable(page, PROJECT_PATH + "/traces");
  await settle(page);
  await page.waitForSelector("table tbody tr", { timeout: 30000 });
  await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("button")).filter((b) => /^列|^Columns/.test((b.textContent || "").trim()));
    const visible = buttons.find((b) => b.getBoundingClientRect().width > 0);
    if (visible) visible.click();
  });
  const columnPopover = page.locator('[data-radix-popper-content-wrapper], [role="dialog"]').last();
  await expect(columnPopover.getByText("全选所有列")).toBeVisible();
  await expect(columnPopover.getByText("Select All Columns")).toHaveCount(0);
  await expectNoEnglishUi(page, "column-selector", '[data-radix-popper-content-wrapper]');
  await page.keyboard.press("Escape");

  monitors.consoleErrors = monitors.consoleErrors.filter((msg) => !/Failed to load resource: net::ERR_CONNECTION_CLOSED/.test(msg));
  assertMonitorClean(monitors);
  await context.close();
});

test("trace quick filter applies and restores the real table query", async ({ browser }) => {
  test.setTimeout(120000);
  const { context, page } = await authenticatedPage(browser);
  const monitors = attachMonitors(page);
  await page.goto(PROJECT_PATH + "/traces?dateRange=30d", { waitUntil: "domcontentloaded" });
  await settle(page);
  await page.waitForFunction(() => document.querySelectorAll("table tbody tr").length >= 50, null, { timeout: 30000 });
  const initialRows = await page.locator("table tbody tr").count();

  await page.locator('[data-te-filter="error"]').click();
  await page.waitForURL((url) => (url.searchParams.get("filter") || "").includes("ERROR"));
  await page.waitForFunction((expectedRows) => {
    const rowCount = document.querySelectorAll("table tbody tr").length;
    return rowCount > 0 && rowCount < expectedRows;
  }, initialRows, { timeout: 30000 });
  expect(await page.locator("table tbody tr").count()).toBeLessThan(initialRows);
  await expect(page.locator('[data-te-filter="error"]')).toHaveAttribute("aria-pressed", "true");

  await page.locator('[data-te-filter="error"]').click();
  await page.waitForURL((url) => !url.searchParams.has("filter"));
  await page.waitForFunction((expectedRows) => document.querySelectorAll("table tbody tr").length === expectedRows, initialRows, { timeout: 30000 });
  await expect(page.locator('[data-te-filter="error"]')).toHaveAttribute("aria-pressed", "false");
  assertMonitorClean(monitors);
  await context.close();
});

test("evaluator template opens the real form and pre-fills or shows a guide", async ({ browser }) => {
  test.setTimeout(120000);
  const { context, page } = await authenticatedPage(browser);
  const monitors = attachMonitors(page);
  await page.goto(PROJECT_PATH + "/evals", { waitUntil: "domcontentloaded" });
  await settle(page);
  const firstCard = page.locator('[data-te-panel="evaluators"] .te-eval-card').first();
  const templateName = (await firstCard.locator("h3").textContent())?.trim() || "";
  await firstCard.getByRole("button", { name: /使用此模板/ }).click();
  await page.waitForURL(/\/evals\/templates\/new/);
  await settle(page);
  await expect.poll(async () => {
    const nameInput = page.locator('input[name="scoreName"], input[name="name"]').first();
    const filled = await nameInput.count() ? await nameInput.inputValue() : "";
    const guide = await page.locator('[data-te-panel="evaluator-guide"]').count();
    return filled === templateName || guide > 0;
  }, { timeout: 12000 }).toBeTruthy();
  assertMonitorClean(monitors);
  await context.close();
});

test("settings SDK card switches, copies, and unmounts outside its route whitelist", async ({ browser }) => {
  test.setTimeout(120000);
  const { context, page } = await authenticatedPage(browser, ["clipboard-read", "clipboard-write"]);
  const monitors = attachMonitors(page);
  await page.goto(PROJECT_PATH + "/settings/api-keys", { waitUntil: "domcontentloaded" });
  await settle(page);
  const card = page.locator('[data-te-panel="settings"] .te-sdk-card');
  await expect(card).toBeVisible();

  const assertZeroVisibleCodePrefixLeaks = async () => {
    const visibleCodeLeaks = await page.evaluate(() => {
      const hidden = (el: Element | null) => {
        if (!el) return true;
        if (el.closest("[data-te-hidden]")) return true;
        const s = window.getComputedStyle(el);
        if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0") return true;
        const r = el.getBoundingClientRect();
        return r.width === 0 || r.height === 0;
      };
      return Array.from(document.querySelectorAll("pre, code"))
        .filter((el) => !hidden(el))
        .map((el) => (el.textContent || "").replace(/\s+/g, " ").trim())
        .filter((txt) => /pk-lf-|sk-lf-|LANGFUSE_SECRET_KEY|LANGFUSE_PUBLIC_KEY|@langfuse|LangfuseSpanProcessor|langfuse\.com|github\.com\/langfuse/i.test(txt));
    });
    expect(visibleCodeLeaks, "visible pre/code prefix leaks").toEqual([]);
  };

  await expect(page.locator('[data-te-hidden="true"]').first()).toBeHidden();

  const otelBody = (await card.locator('[data-te-sdk-code="otel"]').textContent()) || "";
  expect(otelBody).toContain("baseUrl");
  expect(otelBody).toContain("forceFlush");
  expect(otelBody).toContain("const rootObsId = turn.spanContext().spanId;");
  expect(otelBody).toContain('turn.setAttribute("langfuse.observation.type", "agent")');
  expect(otelBody).toContain('gen.setAttribute("langfuse.observation.type", "generation")');
  expect(otelBody).toContain('turn.setAttribute("langfuse.experiment.item.root_observation_id", rootObsId)');
  expect(otelBody).not.toMatch(/pk-lf-|sk-lf-|@langfuse|LangfuseSpanProcessor|langfuse\.com|github\.com\/langfuse/i);
  assertDebrand(await collectGate(page));
  await assertZeroVisibleCodePrefixLeaks();

  await card.getByRole("tab", { name: "CLI 环境变量绑实验" }).click();
  const expBody = (await card.locator('[data-te-sdk-code="experiment"]').textContent()) || "";
  expect(expBody).toContain('const expId = "exp-v2-" + Date.now()');
  expect(expBody.indexOf('const expId = "exp-v2-" + Date.now()')).toBeLessThan(
    expBody.indexOf("for (const item of items.data)"),
  );
  expect(expBody).toContain("DSH_LANGFUSE_EXPERIMENT_ID: expId");
  expect(expBody).toContain("turn.spanContext().spanId");
  expect(expBody).not.toContain("crypto.randomBytes");
  expect(expBody).not.toMatch(/pk-lf-|sk-lf-|@langfuse|LangfuseSpanProcessor|langfuse\.com|github\.com\/langfuse/i);
  assertDebrand(await collectGate(page));
  await assertZeroVisibleCodePrefixLeaks();

  await card.getByRole("button", { name: "复制代码" }).click();
  await expect(card.getByRole("button", { name: "已复制" })).toBeVisible();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toContain("http://localhost:4180");
  expect(clipboard).toContain("DSH_LANGFUSE_EXPERIMENT_ID: expId");
  expect(clipboard).toContain("turn.spanContext().spanId");

  await card.getByRole("tab", { name: "AI 助手接入提示词" }).click();
  const promptBody = (await card.locator('[data-te-sdk-code="prompt"]').textContent()) || "";
  expect(promptBody).toContain("forceFlush");
  expect(promptBody).toContain("langfuse.observation.type");
  expect(promptBody).toContain("turn.spanContext().spanId");
  expect(promptBody).toContain("langfuse.experiment.item.root_observation_id");
  expect(promptBody).not.toMatch(/pk-lf-|sk-lf-|@langfuse|LangfuseSpanProcessor|langfuse\.com|github\.com\/langfuse/i);
  assertDebrand(await collectGate(page));
  await assertZeroVisibleCodePrefixLeaks();

  await page.locator('a[href="' + PROJECT_PATH + '/settings/members"]').click();
  await page.waitForURL(/\/settings\/members$/);
  await settle(page);
  await expect(page.locator('[data-te-panel="settings"]')).toHaveCount(0);

  await gotoStable(page, PROJECT_PATH + "/settings");
  await settle(page);
  await expect(page.locator('[data-te-panel="settings"]')).toHaveCount(1);

  await gotoStable(page, "/organization/zhiwei-org/settings");
  await settle(page);
  await expect(page.locator('[data-te-panel="settings"]')).toHaveCount(0);

  assertMonitorClean(monitors);
  await context.close();
});

test("cross-project switcher keeps sidebar section headers deduplicated and filter popover Chinese", async ({ browser }) => {
  test.setTimeout(180000);
  const { context, page } = await authenticatedPage(browser);
  const monitors = attachMonitors(page);

  async function readSidebarGroupHeaders() {
    return page.evaluate(() => {
      const content = document.querySelector('[data-sidebar="content"]');
      if (!content) return [];
      const hidden = (el: Element) => {
        if (el.closest("[data-te-hidden]")) return true;
        const s = window.getComputedStyle(el);
        return s.display === "none" || s.visibility === "hidden";
      };
      const visualTop = (el: Element) => {
        const boxHost = el.querySelector("a, [data-sidebar='menu-button'], button") || el;
        const top = boxHost.getBoundingClientRect().top;
        if (top > 0) return top;
        return Number((el as HTMLElement).style.getPropertyValue("--te-order") || 0);
      };
      return Array.from(content.querySelectorAll("[data-te-nav-leader]"))
        .filter((el) => !hidden(el))
        .sort((a, b) => visualTop(a) - visualTop(b))
        .map((el) => el.getAttribute("data-te-nav-group") || "")
        .filter(Boolean);
    });
  }

  await gotoStable(page, PROJECT_PATH);
  await settle(page);
  expect(await readSidebarGroupHeaders()).toEqual(["评测中心", "提示词与调试", "调用观测"]);

  // 通过顶栏项目切换器软跳转至「云写作·灵小墨Agent评测」
  await page.locator("#page-header").getByRole("button", { name: /tree_eval-demo/ }).first().click();
  const lxmoOption = page.locator('[role="menuitem"], [role="option"], a').filter({ hasText: "云写作·灵小墨Agent评测" }).first();
  await expect(lxmoOption).toBeVisible();
  await lxmoOption.click();
  await page.waitForURL((url) => /^\/project\/[^/]+/.test(url.pathname) && !url.pathname.startsWith(PROJECT_PATH), { timeout: 30000 });
  await settle(page);
  expect(await readSidebarGroupHeaders()).toEqual(["评测中心", "提示词与调试", "调用观测"]);

  // 进入灵小墨调用链路页校验筛选值占位符、展开/收起按钮汉化与无乱码
  const lxmoProjectMatch = new URL(page.url()).pathname.match(/^\/project\/[^/]+/);
  expect(lxmoProjectMatch).toBeTruthy();
  await gotoStable(page, lxmoProjectMatch![0] + "/traces?dateRange=30d");
  await settle(page);
  await page.waitForSelector("table tbody tr", { timeout: 30000 });

  // 显式确保左侧分面筛选抽屉及多值分面组「名称」处于展开态，禁止条件包裹跳过断言
  const filterSearchInput = page.locator('input[placeholder="搜索筛选"]').first();
  if ((await filterSearchInput.count()) === 0 || !(await filterSearchInput.isVisible())) {
    await page.getByRole("button", { name: /^筛选/ }).first().click();
    await settle(page);
  }
  const nameFacetTrigger = page.locator("button[aria-expanded]").filter({ hasText: /^名称$/ }).first();
  if ((await nameFacetTrigger.count()) > 0 && (await nameFacetTrigger.getAttribute("aria-expanded")) === "false") {
    await nameFacetTrigger.click();
    await settle(page);
  }

  const filterInput = page.locator('input[placeholder="筛选值"]').first();
  await expect(filterInput).toBeVisible();

  const showMoreBtn = page.getByRole("button", { name: "展开更多" }).first();
  await expect(showMoreBtn).toBeVisible();
  await showMoreBtn.click();
  await expect(page.getByRole("button", { name: "收起" }).first()).toBeVisible();
  await expectNoEnglishUi(page, "lingxiaomo-traces-filter");
  expect((await page.locator("body").innerText()).match(/\uFFFD/g) || []).toHaveLength(0);

  // 检索并点开「章节摘要·第 4 章」样本，硬断言正文含「车主留下的工牌」且全页零 U+FFFD
  const traceSearch = page.getByRole("combobox", { name: "搜索" }).first();
  await expect(traceSearch).toBeVisible();
  await traceSearch.click();
  await page.keyboard.type("章节摘要·第 4 章");
  await page.keyboard.press("Enter");
  await settle(page);
  const chapterRow = page.locator("table tbody tr").filter({ hasText: "章节摘要·第 4 章" }).first();
  await expect(chapterRow).toBeVisible({ timeout: 30000 });
  await chapterRow.click();
  await settle(page);
  await expect(page.getByText(/车主留下的工牌/).first()).toBeVisible({ timeout: 15000 });
  expect((await page.locator("body").innerText()).match(/\uFFFD/g) || []).toHaveLength(0);
  await page.keyboard.press("Escape");
  await settle(page);

  // 再通过项目切换器切回 tree_eval-demo，二次校验无重复分组标题
  await page.locator("#page-header").getByRole("button", { name: /云写作·灵小墨Agent评测/ }).first().click();
  const demoOption = page.locator('[role="menuitem"], [role="option"], a').filter({ hasText: "tree_eval-demo" }).first();
  await expect(demoOption).toBeVisible();
  await demoOption.click();
  await page.waitForURL((url) => url.pathname.startsWith(PROJECT_PATH), { timeout: 30000 });
  await settle(page);
  expect(await readSidebarGroupHeaders()).toEqual(["评测中心", "提示词与调试", "调用观测"]);

  monitors.consoleErrors = monitors.consoleErrors.filter((msg) => !/Failed to load resource: net::ERR_CONNECTION_CLOSED/.test(msg));
  assertMonitorClean(monitors);
  await context.close();
});

test("empty project traces onboarding stays Chinese and hides upstream skill prompt", async ({ browser }) => {
  test.setTimeout(180000);
  const { context: adminContext, page: adminPage } = await authenticatedPage(browser);
  await gotoStable(adminPage, "/organization/zhiwei-org");
  await settle(adminPage);

  const emptyProjectId = await adminPage.evaluate(async () => {
    const res = await fetch("/api/trpc/projects.create?batch=1", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ "0": { json: { name: "空项目引导验收", orgId: "zhiwei-org" } } }),
    });
    const payload = await res.json();
    const first = Array.isArray(payload) ? payload[0] : payload;
    const id = first?.result?.data?.json?.id;
    if (!id) throw new Error("Failed to create temporary empty project: " + JSON.stringify(payload));
    return id as string;
  });

  try {
    // 重新登录刷新 NextAuth JWT 会话中的项目权限列表
    const { context: verifyContext, page: verifyPage } = await authenticatedPage(browser);
    const monitors = attachMonitors(verifyPage);
    await gotoStable(verifyPage, `/project/${emptyProjectId}/traces`);
    await settle(verifyPage);

    await expect(verifyPage.getByText("等待第一条调用链路", { exact: true })).toBeVisible({ timeout: 30000 });
    await expect(verifyPage.getByText("先接入一条调用链路，只需一分钟", { exact: true })).toBeVisible();
    await expect(verifyPage.getByText("先创建 API 密钥，再让编码助手把观测接入你的应用。", { exact: true })).toBeVisible();
    await expect(verifyPage.getByRole("heading", { name: "创建 API 密钥", exact: true })).toBeVisible();
    await expect(verifyPage.getByText("你的应用需要通过 API 密钥将调用链路发送至 tree_eval。", { exact: true })).toBeVisible();
    await expect(verifyPage.getByRole("heading", { name: "运行你的应用——调用链路将显示在这里", exact: true })).toBeVisible();
    await expect(verifyPage.getByText("应用发起大模型调用后，调用链路会在几秒内显示在此处。", { exact: true })).toBeVisible();
    await expect(verifyPage.getByText(/github\.com\/langfuse\/skills/i)).toBeHidden();

    await expectNoBrandLeak(verifyPage);
    await expectNoEnglishUi(verifyPage, "traces-empty-onboarding");
    await saveEvidence(verifyPage, "traces-empty-onboarding");

    monitors.consoleErrors = monitors.consoleErrors.filter((msg) => !/Failed to load resource: net::ERR_CONNECTION_CLOSED/.test(msg));
    assertMonitorClean(monitors);
    await verifyContext.close();
  } finally {
    await adminPage.evaluate(async (projectId) => {
      await fetch("/api/trpc/projects.delete?batch=1", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ "0": { json: { projectId } } }),
      });
    }, emptyProjectId).catch(() => {});
    await adminPage.waitForTimeout(1500);
    await adminContext.close();
  }
});

test("DeepSeek-Harness live evaluation project renders Kimi cost, experiments, and Chinese score rationales cleanly", async ({ browser }) => {
  test.setTimeout(180000);
  const { context, page } = await authenticatedPage(browser);
  const monitors = attachMonitors(page);

  await gotoStable(page, PROJECT_PATH);
  await settle(page);

  await page.locator("#page-header").getByRole("button", { name: /tree_eval-demo/ }).first().click();
  const dshOption = page.locator('[role="menuitem"], [role="option"], a').filter({ hasText: "DeepSeek-Harness·真实Agent评测" }).first();
  await expect(dshOption).toBeVisible();
  await dshOption.click();
  await page.waitForURL((url) => /^\/project\/[^/]+/.test(url.pathname) && !url.pathname.startsWith(PROJECT_PATH), { timeout: 30000 });
  await settle(page);

  const dshProjectMatch = new URL(page.url()).pathname.match(/^\/project\/[^/]+/);
  expect(dshProjectMatch).toBeTruthy();
  const dshBase = dshProjectMatch![0];

  await expect.poll(async () => {
    const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    const match = text.match(/模型费用\s*(\$[\d,.]+)/);
    return Boolean(match && match[1] !== "$0.00" && /kimi-(?:for-coding|k3\.1-pro)/i.test(text));
  }, { timeout: 30000 }).toBeTruthy();
  await expectNoBrandLeak(page);
  await expectNoEnglishUi(page, "dsh-overview");

  await gotoStable(page, dshBase + "/experiments");
  await settle(page);
  await expect(page.locator("table tbody tr").filter({ hasText: /dsh-kimi-v2-disciplined/ }).first()).toBeVisible({ timeout: 30000 });
  await expect(page.locator("table tbody tr").filter({ hasText: /dsh-kimi-v1-baseline/ }).first()).toBeVisible({ timeout: 30000 });
  await expectNoBrandLeak(page);
  await expectNoEnglishUi(page, "dsh-experiments");

  await gotoStable(page, dshBase + "/scores");
  await settle(page);
  await expect(page.locator("table tbody tr").filter({ hasText: /kimi_judge_quality|trajectory_read_edit_verify|sandbox_verification_pass/ }).first()).toBeVisible({ timeout: 30000 });
  await expectNoBrandLeak(page);
  await expectNoEnglishUi(page, "dsh-scores");
  expect((await page.locator("body").innerText()).match(/\uFFFD/g) || []).toHaveLength(0);

  await gotoStable(page, dshBase + "/settings/api-keys");
  await settle(page);
  await expect(page.locator("table tbody tr")).toHaveCount(1);
  const dshCodeLeaks = await page.evaluate(() => {
    const hidden = (el: Element | null) => {
      if (!el) return true;
      if (el.closest("[data-te-hidden]")) return true;
      const s = window.getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0") return true;
      const r = el.getBoundingClientRect();
      return r.width === 0 || r.height === 0;
    };
    return Array.from(document.querySelectorAll("pre, code"))
      .filter((el) => !hidden(el))
      .map((el) => (el.textContent || "").replace(/\s+/g, " ").trim())
      .filter((txt) => /pk-lf-|sk-lf-|LANGFUSE_SECRET_KEY/i.test(txt));
  });
  expect(dshCodeLeaks).toEqual([]);

  monitors.consoleErrors = monitors.consoleErrors.filter((msg) => !/Failed to load resource: net::ERR_CONNECTION_CLOSED/.test(msg));
  assertMonitorClean(monitors);
  await context.close();
});

