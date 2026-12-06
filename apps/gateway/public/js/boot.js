import { whenHydrated, createDomGuard, wrapHistory, hideNode } from "./dom-guard.js";
import { runDebrand } from "./debrand-sanitizer.js";
import { runNavRestructure } from "./nav-restructure.js";
import { createI18nEngine } from "./i18n-engine.js";
import { runEmptyStateEnhance, cleanupOwned } from "./empty-state-enhance.js";

const DEFAULT_CONFIG = {
  version: "2",
  brandName: "tree_eval",
  brandShortName: "tree_eval",
  locale: "zh-CN",
  apiBase: "/brand",
  publicOrigin: "http://localhost:4180",
  features: { debrand: true, navRestructure: true, i18n: true, emptyStateEnhance: true },
  hiddenNavPaths: ["/llm-connections", "/skills", "/alerts", "/users", "/dashboards"],
  blockedDomains: ["langfuse.com", "github.com/langfuse", "cal.com", "youtube.com", "youtu.be"],
};

function readConfig() {
  const injected = window.__TREE_EVAL_CONFIG__ || {};
  const config = Object.assign({}, DEFAULT_CONFIG, injected);
  config.hasC002 = !!(injected && injected.features);
  return config;
}

const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" width="48" height="48" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#1668DC"/><circle cx="18" cy="5" r="2.2" fill="#FFFFFF"/><circle cx="6" cy="12" r="2.2" fill="#FFFFFF"/><circle cx="18" cy="19" r="2.2" fill="#FFFFFF"/><path d="M8.4 10.6L15.6 6.5" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/><path d="M8.4 13.4L15.6 17.5" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/></svg>';

function applyFavicon() {
  document.querySelectorAll("link[rel='icon'],link[rel='shortcut icon']").forEach(function (icon) {
    if (icon.getAttribute("href") !== "/icon.svg") icon.setAttribute("href", "/icon.svg");
  });
}

function isLoginPage() {
  return /\/auth\/sign-in(?:\/|$)/.test(window.location.pathname);
}

function loginEmailInput() {
  return document.querySelector('input[name="email"], input[type="email"]');
}

function applyLoginBrand() {
  const email = loginEmailInput();
  if (isLoginPage() && email) document.documentElement.setAttribute("data-te-page", "login");
  else if (!isLoginPage()) document.documentElement.removeAttribute("data-te-page");
  if (!email) return;
  if (document.querySelector('[data-te-owned="logo"]')) {
    if (email.getAttribute("placeholder") !== "请输入企业邮箱") {
      email.setAttribute("placeholder", "请输入企业邮箱");
    }
    return;
  }

  const card = email.closest(".bg-card, [class*='max-w-[480px]'], [class*='max-w-[400px]']");
  const heading = (card && card.querySelector("h1,h2")) || document.querySelector("h1,h2");
  const form = email.closest("form");
  const host = card || (heading && heading.parentElement) || (form && form.parentElement);
  if (!host) return;

  const mark = document.createElement("div");
  mark.setAttribute("data-te-owned", "logo");
  mark.className = "te-brand-mark";
  mark.innerHTML = LOGO_SVG + "<strong>tree_eval</strong><span>企业级大模型评测与观测工作台</span>";
  host.insertBefore(mark, host.firstChild);
  if (heading) hideNode(heading, "logo");
  if (email && email.getAttribute("placeholder") !== "请输入企业邮箱") {
    email.setAttribute("placeholder", "请输入企业邮箱");
  }
}

function applySidebarBrand() {
  const header = document.querySelector("[data-sidebar='header']");
  if (!header || header.querySelector('[data-te-owned="sidebar-logo"]')) return;
  const mark = document.createElement("div");
  mark.setAttribute("data-te-owned", "sidebar-logo");
  mark.className = "te-sidebar-logo-row";
  mark.innerHTML = '<span class="te-sidebar-brand">'
    + LOGO_SVG.replace('width="48" height="48"', 'width="24" height="24"')
    + "<strong>tree_eval</strong></span>";
  header.insertBefore(mark, header.firstChild);
}

function applyChrome() {
  document.documentElement.lang = "zh-CN";
  applyFavicon();
  applyLoginBrand();
  applySidebarBrand();
}

const config = readConfig();
let i18n = { apply: function () {} };

function paint() {
  applyChrome();
  runDebrand(config);
  runNavRestructure(config);
  i18n.apply();
  return runEmptyStateEnhance(config);
}

function onRouteChange() {
  window.__teEmptyRoute = "";
  cleanupOwned();
  guard.schedule();
}

const guard = createDomGuard({ onFlush: paint });

whenHydrated().then(function () {
  wrapHistory(onRouteChange);
  return createI18nEngine(config);
}).then(function (engine) {
  i18n = engine;
  guard.start();
  paint();
}).catch(function () {
  guard.start();
  paint();
});
