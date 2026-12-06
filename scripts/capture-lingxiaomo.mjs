#!/usr/bin/env node
// 灵小墨演示项目核心页面截图与门禁：零 Langfuse 文案泄露、零控制台/页面错误。
import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(ROOT, "tests/e2e/package.json"));
const { chromium } = require("@playwright/test");

const HOST = process.env.ZHIWEI_HOST || "http://localhost:4180";
const EMAIL = process.env.ZHIWEI_DEMO_EMAIL || "demo@zhiwei.local";
const PASSWORD = process.env.ZHIWEI_DEMO_PASSWORD || "Zhiwei-demo-2026";
const EVIDENCE_DIR = path.join(ROOT, "docs/quality/evidence/lingxiaomo");

const PAGES = [
  { id: "overview", path: "", ready: "main" },
  { id: "datasets", path: "/datasets", ready: "table tbody tr" },
  { id: "experiments", path: "/experiments", ready: "table tbody tr" },
  { id: "traces", path: "/traces", ready: "table tbody tr" },
  { id: "annotation-queues", path: "/annotation-queues", ready: "main" },
];

async function login(page) {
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

async function settle(page) {
  await page.waitForFunction(() => document.readyState === "complete");
  await page.waitForFunction(() => !/langfuse/i.test(document.title), null, { timeout: 20000 });
  await page.waitForTimeout(1500);
}

async function main() {
  const keys = JSON.parse(await fs.readFile(path.join(ROOT, ".cache/lingxiaomo-keys.json"), "utf8"));
  const projectId = keys.projectId;
  if (!projectId) throw new Error(".cache/lingxiaomo-keys.json 缺少 projectId，请先运行 scripts/seed-lingxiaomo.mjs");
  await fs.mkdir(EVIDENCE_DIR, { recursive: true });

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: HOST, locale: "zh-CN" });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await login(page);
  const results = [];
  for (const spec of PAGES) {
    const url = "/project/" + projectId + spec.path;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.locator(spec.ready).first().waitFor({ state: "visible", timeout: 30000 });
    await settle(page);
    const leakage = await page.evaluate(() => {
      const text = document.body ? document.body.innerText : "";
      const match = text.match(/.{0,40}langfuse.{0,40}/i);
      return match ? match[0] : null;
    });
    const file = path.join(EVIDENCE_DIR, spec.id + ".png");
    await page.screenshot({ path: file, fullPage: false });
    results.push({ id: spec.id, file: path.relative(ROOT, file), leakage });
    console.log("[capture]", spec.id, leakage ? "LEAK: " + leakage : "ok");
  }
  await browser.close();

  const leaked = results.filter((row) => row.leakage);
  if (leaked.length > 0) throw new Error("页面存在 Langfuse 文案泄露：" + JSON.stringify(leaked, null, 2));
  const hydration = [...consoleErrors, ...pageErrors].filter((msg) => /#418|#423|#425|Minified React error|removeChild/i.test(msg));
  if (hydration.length > 0) throw new Error("页面存在水合错误：" + hydration.join("\n"));
  if (pageErrors.length > 0) throw new Error("页面存在 JS 错误：" + pageErrors.join("\n"));
  if (consoleErrors.length > 0) throw new Error("页面存在控制台错误：" + consoleErrors.join("\n"));
  console.log("[capture] done:", results.map((row) => row.file).join(", "));
}

main().catch((error) => {
  console.error("[capture] failed", error);
  process.exit(1);
});
