import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, resolveGatewayOptions } from "./config.js";
import { handleBff } from "./bff-routes.js";
import { handleDemoUi } from "./demo/demo-pages.js";
import { startDemoUpstream } from "./demo/demo-upstream.js";
import { proxyRequest } from "./proxy.js";
import { isStaticPath, rawPathname, serveStatic } from "./static-assets.js";
import { handleWorkbench } from "./workbench/router.js";

export { loadConfig } from "./config.js";
export { rewriteHtml } from "./html-rewriter.js";
export { rewriteCookie, rewriteLocation } from "./proxy.js";
export { createDemoStore } from "./demo/demo-store.js";
export { createDemoUpstreamServer, startDemoUpstream } from "./demo/demo-upstream.js";

export function createGateway(options = {}) {
  const config = resolveGatewayOptions(options);
  const server = http.createServer(function (req, res) {
    Promise.resolve(dispatch(req, res, config)).catch(function () {
      if (res.headersSent) {
        res.end();
        return;
      }
      res.writeHead(500, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify({ error: "internal_error" }));
    });
  });
  server.__gatewayConfig = config;
  return server;
}

async function dispatch(req, res, config) {
  const requestUrl = new URL(req.url, "http://gateway.local");
  const pathname = rawPathname(req.url);

  if (isStaticPath(pathname)) {
    const handled = await serveStatic(req, res, requestUrl, config);
    if (handled) return;
  }

  if (requestUrl.pathname === "/brand" || requestUrl.pathname.startsWith("/brand/")) {
    await handleBff(req, res, requestUrl, config);
    return;
  }

  if (requestUrl.pathname === "/workbench" || requestUrl.pathname.startsWith("/workbench/")) {
    await handleWorkbench(req, res, requestUrl, config);
    return;
  }

  if (config.demoMode) {
    const handledDemo = await handleDemoUi(req, res, requestUrl, config);
    if (handledDemo) return;
  }

  proxyRequest(req, res, requestUrl, config);
}

export async function startDemoGateway(options = {}) {
  const envDemoPort = process.env.DEMO_PORT || process.env.TREE_EVAL_PORT || process.env.PORT;
  const listenPort = options.port !== undefined ? Number(options.port) : Number(envDemoPort ?? 4180);
  const listenHost = options.listenHost || process.env.LISTEN_HOST || "0.0.0.0";
  const demoUpstream = await startDemoUpstream({
    host: "127.0.0.1",
    port: 0,
    dataDir: options.dataDir,
    snapshotPath: options.snapshotPath,
  });

  const safeConfigPort = listenPort >= 1 && listenPort <= 65535 ? listenPort : 4180;
  const server = createGateway({
    ...options,
    demoMode: true,
    upstreamUrl: demoUpstream.url,
    defaultProjectId: options.defaultProjectId || "zhiwei-demo",
    publicOrigin: options.publicOrigin || `http://localhost:${safeConfigPort}`,
    env: {
      ...process.env,
      PORT: String(safeConfigPort),
      UPSTREAM_URL: demoUpstream.url,
      DEMO_MODE: "1",
    },
  });

  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(listenPort, listenHost, resolve);
    });
  } catch (err) {
    await demoUpstream.close();
    throw err;
  }

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : safeConfigPort;
  if (!options.publicOrigin && server.__gatewayConfig) {
    server.__gatewayConfig.port = actualPort;
    server.__gatewayConfig.publicOrigin = `http://localhost:${actualPort}`;
  }

  const close = async () => {
    await new Promise((resolve) => server.close(() => resolve()));
    await demoUpstream.close();
  };

  return {
    server,
    demoUpstream,
    port: actualPort,
    url: `http://localhost:${actualPort}`,
    close,
  };
}

function parseCliFlags(argv) {
  let demo = false;
  let port = undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--demo") {
      demo = true;
    } else if (arg === "--port" && argv[i + 1]) {
      port = Number(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith("--port=")) {
      port = Number(arg.slice("--port=".length));
    }
  }
  return { demo, port };
}

function listenAndTrap(server, config) {
  server.listen(config.port, config.listenHost);
  const shutdown = function () {
    server.close(function () {
      process.exit(0);
    });
    setTimeout(function () {
      process.exit(1);
    }, 10000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  return server;
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}
const isDirect = isExecutedDirectly();
if (isDirect) {
  const flags = parseCliFlags(process.argv.slice(2));
  const wantDemo = flags.demo || process.env.DEMO_MODE === "1" || process.env.DEMO_MODE === "true";
  if (wantDemo) {
    startDemoGateway({ port: flags.port })
      .then((runtime) => {
        console.log(`[tree_eval --demo] Zero-Docker sandbox ready: ${runtime.url}`);
        console.log("[tree_eval --demo] Preloaded real sanitized Kimi 8-task traces (18 traces, 215 spans, 80 scores) + CSV datasets");
        console.log(`[tree_eval --demo] Quick links: ${runtime.url}/project/dsh-kimi-demo/datasets | ${runtime.url}/workbench/evaluators | ${runtime.url}/workbench/reports`);
        const shutdown = () => {
          runtime.close().then(() => process.exit(0));
          setTimeout(() => process.exit(1), 8000).unref();
        };
        process.on("SIGTERM", shutdown);
        process.on("SIGINT", shutdown);
      })
      .catch((err) => {
        console.error("[tree_eval --demo] startup failed:", err?.message || err);
        process.exit(1);
      });
  } else {
    const config = loadConfig();
    listenAndTrap(createGateway(config), config);
  }
}
