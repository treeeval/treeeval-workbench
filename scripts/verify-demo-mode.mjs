#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startDemoGateway } from "../apps/gateway/src/server.js";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");

async function main() {
  const tmpStateDir = await fs.mkdtemp(path.join(os.tmpdir(), "te-demo-smoke-"));
  const runtime = await startDemoGateway({
    port: 0,
    listenHost: "127.0.0.1",
    workbenchStateDir: tmpStateDir,
  });

  try {
    const host = `http://127.0.0.1:${runtime.port}`;
    console.log(`[demo-smoke] Zero-Docker sandbox booted on ${host}`);

    const coreRoutes = [
      "/brand/health",
      "/workbench/onboarding?projectId=dsh-kimi-demo",
      "/workbench/evaluators?projectId=dsh-kimi-demo",
      "/workbench/reports?projectId=dsh-kimi-demo",
      "/project/dsh-kimi-demo/datasets",
      "/project/dsh-kimi-demo/traces",
      "/project/dsh-kimi-demo/evals",
      "/project/dsh-kimi-demo/annotation-queues",
    ];
    for (const r of coreRoutes) {
      const res = await fetch(`${host}${r}`);
      assert.equal(res.status, 200, `Core route ${r} returned HTTP ${res.status}`);
    }
    console.log(`[demo-smoke] All ${coreRoutes.length} core HTTP routes returned 200 OK`);

    await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [path.join(REPO_ROOT, "examples/agent-onboarding/verify-onboarding.mjs")],
        {
          cwd: REPO_ROOT,
          env: {
            ...process.env,
            TREE_EVAL_HOST: host,
          },
          stdio: "inherit",
        },
      );
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        reject(new Error("verify-onboarding.mjs timed out after 90s"));
      }, 90_000);
      child.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`verify-onboarding.mjs exited with code ${code}`));
      });
    });
    console.log("[demo-smoke] PASS — Zero-Docker demo mode + Node/Python OTel v4 SDKs verified end-to-end.");
  } finally {
    await runtime.close();
    await fs.rm(tmpStateDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("[demo-smoke] FAILED:", err);
  process.exit(1);
});
