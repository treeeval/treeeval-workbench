const FIBER_PREFIXES = ["__reactContainer$", "__reactFiber$", "__reactInternalInstance$"];

function hasFiber(node) {
  if (!node) return false;
  const keys = Object.keys(node);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    for (let j = 0; j < FIBER_PREFIXES.length; j += 1) {
      if (key.startsWith(FIBER_PREFIXES[j])) return true;
    }
  }
  return false;
}

function findHydratedRoot() {
  const candidates = [
    document.getElementById("__next"),
    document.getElementById("root"),
    document.querySelector("[data-reactroot]"),
    document.body,
    document.documentElement,
  ];
  for (let i = 0; i < candidates.length; i += 1) {
    const node = candidates[i];
    if (hasFiber(node)) return node;
    if (node && node.firstElementChild && hasFiber(node.firstElementChild)) return node;
  }
  return null;
}

function waitFrames(count) {
  return new Promise(function (resolve) {
    function tick(left) {
      if (left <= 0) {
        resolve();
        return;
      }
      requestAnimationFrame(function () { tick(left - 1); });
    }
    tick(count);
  });
}

function hasAppChrome() {
  return !!(
    document.querySelector('input[name="email"], input[type="email"], [data-sidebar="sidebar"], form, main')
  );
}

export function whenHydrated() {
  return new Promise(function (resolve) {
    const started = Date.now();
    function ready() {
      const found = findHydratedRoot();
      const chrome = hasAppChrome();
      const elapsed = Date.now() - started;
      if ((found && chrome) || (chrome && elapsed > 4000) || elapsed > 12000) {
        waitFrames(2).then(resolve);
        return;
      }
      requestAnimationFrame(ready);
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", ready, { once: true });
      return;
    }
    ready();
  });
}

export function isOwnedNode(node) {
  if (!node) return false;
  if (node.nodeType === Node.TEXT_NODE) {
    return !!(node.parentElement && node.parentElement.closest("[data-te-owned]"));
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    return !!node.closest("[data-te-owned]");
  }
  return false;
}

export function isSkipTranslateZone(node) {
  const el = node && node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  if (!el || !el.closest) return true;
  return !!el.closest("script,style,noscript,code,pre,kbd,samp,textarea,input,select,option,td,[role='cell'],[role='gridcell'],[contenteditable='true'],[translate='no'],[data-no-translate],.cm-editor,.monaco-editor,.cm-content,[data-te-owned]");
}

export function hideNode(node, reason) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return;
  if (!node.getAttribute("data-te-hidden")) {
    node.setAttribute("data-te-hidden", reason || "true");
  }
}

export function setNativeValue(el, value) {
  if (!el) return;
  const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor && descriptor.set) descriptor.set.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export function createDomGuard(options) {
  const onFlush = options && options.onFlush ? options.onFlush : function () {};
  let isMutating = false;
  let queued = false;
  let observer = null;
  function flush() {
    queued = false;
    if (isMutating) return;
    isMutating = true;
    Promise.resolve(onFlush()).then(function () {}, function () {}).then(function () {
      isMutating = false;
    });
  }
  function schedule() {
    if (queued || isMutating) return;
    queued = true;
    requestAnimationFrame(flush);
  }
  function start() {
    if (observer) return;
    observer = new MutationObserver(function (records) {
      if (isMutating) return;
      for (let i = 0; i < records.length; i += 1) {
        if (isOwnedNode(records[i].target)) continue;
        schedule();
        return;
      }
    });
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class", "href", "placeholder", "aria-label", "title"],
    });
  }
  return { start: start, schedule: schedule };
}

export function wrapHistory(onChange) {
  if (window.__teHistoryWrapped) return;
  window.__teHistoryWrapped = true;
  ["pushState", "replaceState"].forEach(function (method) {
    const original = history[method];
    history[method] = function () {
      const result = original.apply(this, arguments);
      window.dispatchEvent(new Event("te:route-change"));
      return result;
    };
  });
  window.addEventListener("popstate", function () {
    window.dispatchEvent(new Event("te:route-change"));
  });
  window.addEventListener("te:route-change", onChange);
}
