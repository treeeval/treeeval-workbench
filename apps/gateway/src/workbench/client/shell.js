export function readBootstrapState() {
  const el = document.getElementById("wb-bootstrap-data");
  if (!el) return { pageKey: "", projects: [], organizations: [], activeProject: null };
  try {
    return JSON.parse(el.textContent || "{}");
  } catch {
    return { pageKey: "", projects: [], organizations: [], activeProject: null };
  }
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function apiFetch(pathname, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const headers = {
    accept: "application/json",
    "x-requested-with": "fetch",
    ...(options.headers || {}),
  };
  let body = options.body;
  if (body !== undefined && typeof body !== "string") {
    headers["content-type"] = "application/json";
    body = JSON.stringify(body);
  }
  const res = await fetch(pathname, {
    method,
    headers,
    body,
    credentials: "same-origin",
  });
  if (res.status === 401) {
    const cb = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.assign(`/auth/sign-in?callbackUrl=${cb}`);
    throw new Error("登录状态已过期，正在跳转登录页");
  }
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("text/markdown")) {
    const md = await res.text();
    if (!res.ok) throw new Error(md || `请求失败 (${res.status})`);
    return md;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `请求失败 (${res.status})`);
  }
  return data;
}

export async function copyToClipboard(text, buttonEl, copiedLabel = "已复制", idleLabel = null) {
  const original = idleLabel || (buttonEl ? buttonEl.textContent : "复制");
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(String(text ?? ""));
    } else {
      const area = document.createElement("textarea");
      area.value = String(text ?? "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      document.body.removeChild(area);
    }
    if (buttonEl) {
      buttonEl.textContent = copiedLabel;
      buttonEl.setAttribute("data-copied", "true");
      setTimeout(() => {
        buttonEl.textContent = original;
        buttonEl.removeAttribute("data-copied");
      }, 1800);
    }
    return true;
  } catch {
    return false;
  }
}

export function triggerTextDownload(filename, content, mimeType = "text/plain;charset=utf-8") {
  const blob = new Blob([String(content ?? "")], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function initSidebarProjectSwitcher(bootstrapState) {
  const select = document.getElementById("wb-project-select");
  if (!select) return;
  select.addEventListener("change", () => {
    const nextProjectId = select.value;
    if (!nextProjectId) return;
    const url = new URL(window.location.href);
    url.searchParams.set("projectId", nextProjectId);
    url.searchParams.delete("traceId");
    url.searchParams.delete("baselineExp");
    url.searchParams.delete("candidateExp");
    window.location.assign(url.pathname + url.search);
  });

  // Sync URL query param if server selected default project
  if (bootstrapState?.activeProject?.id) {
    const currentUrl = new URL(window.location.href);
    if (!currentUrl.searchParams.get("projectId")) {
      currentUrl.searchParams.set("projectId", bootstrapState.activeProject.id);
      window.history.replaceState({}, "", currentUrl.pathname + currentUrl.search);
    }
  }
}

export function statusLabelText(status) {
  if (status === "pass") return "通过";
  if (status === "warn") return "提示";
  if (status === "fail") return "异常";
  return "待检";
}

export function statusCssClass(status) {
  if (status === "pass") return "wb-status-pass";
  if (status === "warn") return "wb-status-warn";
  if (status === "fail") return "wb-status-fail";
  return "";
}
