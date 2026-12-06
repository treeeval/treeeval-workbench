import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, resolveGatewayOptions } from "./config.js";
import { handleBff } from "./bff-routes.js";
import { proxyRequest } from "./proxy.js";
import { isStaticPath, rawPathname, serveStatic } from "./static-assets.js";
import { handleWorkbench } from "./workbench/router.js";

export { loadConfig } from "./config.js";
export { rewriteHtml } from "./html-rewriter.js";
export { rewriteCookie, rewriteLocation } from "./proxy.js";

export function createGateway(options = {}) {
  const config = resolveGatewayOptions(options);
  return http.createServer(function (req, res) {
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
  proxyRequest(req, res, requestUrl, config);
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

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  const config = loadConfig();
  listenAndTrap(createGateway(config), config);
}
