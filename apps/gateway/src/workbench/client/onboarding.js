import {
  apiFetch,
  copyToClipboard,
  escapeHtml,
  initSidebarProjectSwitcher,
  readBootstrapState,
  statusCssClass,
  statusLabelText,
  triggerTextDownload,
} from "./shell.js";

const boot = readBootstrapState();
initSidebarProjectSwitcher(boot);

const mount = document.getElementById("wb-module-mount");
const heroExtra = document.getElementById("wb-hero-extra");

const state = {
  projectId: boot.activeProject?.id || "",
  projectName: boot.activeProject?.name || "",
  maskedPublicKey: "te_pk_****8f2a",
  templates: null,
  diagnose: null,
  selectedLang: "node",
  selectedTab: "runner",
  selectedDatasetName: "dsh-real-coding-benchmark-v1",
  selectedTraceId: new URL(window.location.href).searchParams.get("traceId") || "",
  bootstrapMode: "existing", // existing | create
  newProjectName: "",
  rotateKey: false,
  bootstrapResult: null,
  pricingCurrency: "CNY",
  pricingFxRate: 7.2,
  selectedModelPreset: "kimi-for-coding",
  customModelName: "kimi-for-coding",
  inputPerMillion: 14.4,
  outputPerMillion: 57.6,
  pricingNotice: "",
  gatewayEndpoint: "https://api.moonshot.cn/v1",
  gatewayWebHost: "api.moonshot.cn",
  gatewayWorkerHost: "api.moonshot.cn",
  gatewayIpSegments: "",
  gatewayHeaders: "User-Agent",
  gatewayReport: null,
  busyMessage: "",
  errorMessage: "",
};

function computePreviewPerToken() {
  const inRaw = Math.max(0, Number(state.inputPerMillion) || 0);
  const outRaw = Math.max(0, Number(state.outputPerMillion) || 0);
  const fx = Number(state.pricingFxRate) > 0 ? Number(state.pricingFxRate) : 7.2;
  const inUsd = state.pricingCurrency === "CNY" ? inRaw / fx / 1_000_000 : inRaw / 1_000_000;
  const outUsd = state.pricingCurrency === "CNY" ? outRaw / fx / 1_000_000 : outRaw / 1_000_000;
  return {
    inUsd: inUsd.toFixed(8),
    outUsd: outUsd.toFixed(8),
  };
}

function getActiveCodeArtifact() {
  const t = state.templates;
  if (!t) return { filename: "loading.txt", code: "正在加载代码模板…" };
  if (state.selectedTab === "prompt") {
    return t.aiPrompt;
  }
  const langKey = state.selectedLang === "python" ? "python" : "node";
  if (state.selectedTab === "decorator") return t.decorators[langKey];
  if (state.selectedTab === "sdk") return t.sdks[langKey];
  return t.runners[langKey];
}

function renderHeroActions() {
  if (!heroExtra) return;
  const traceHref =
    state.projectId && state.diagnose?.traceId
      ? `/project/${encodeURIComponent(state.projectId)}/traces/${encodeURIComponent(state.diagnose.traceId)}`
      : state.projectId
        ? `/project/${encodeURIComponent(state.projectId)}/traces`
        : "/workbench/onboarding";
  heroExtra.innerHTML = `
    <a href="${escapeHtml(traceHref)}" class="wb-btn">查看原生调用树</a>
    <a href="/workbench/evaluators?projectId=${encodeURIComponent(state.projectId)}" class="wb-btn wb-btn-primary">下一步：配置硬规则与校准</a>
  `;
}

function render() {
  renderHeroActions();
  if (!mount) return;

  const diag = state.diagnose?.diagnosis;
  const bucket = state.diagnose?.bucketGuard;
  const recentTraces = state.diagnose?.recentTraces || [];
  const datasets = state.diagnose?.datasets || [];
  const presets = state.templates?.pricingTemplates || [];
  const perToken = computePreviewPerToken();
  const artifact = getActiveCodeArtifact();

  const passSummary = diag
    ? `${diag.passCount} / ${diag.checks.length} 项绿灯`
    : "待选择链路";

  const bucketSummary = bucket && bucket.total > 0
    ? `${bucket.buckets.main.actualPct}% / ${bucket.buckets.edge.actualPct}% / ${bucket.buckets.redline.actualPct}%`
    : "50% / 30% / 20% 基准";

  mount.innerHTML = `
    ${state.errorMessage ? `<div class="wb-notice" role="alert" data-testid="wb-error-banner">操作提示：${escapeHtml(state.errorMessage)}</div>` : ""}
    ${state.busyMessage ? `<div class="wb-notice" role="status">${escapeHtml(state.busyMessage)}</div>` : ""}

    <section class="wb-kpi-strip" aria-label="接入就绪核心指标">
      <div class="wb-kpi-box">
        <span class="wb-kpi-label">当前绑定项目与公钥掩码</span>
        <strong class="wb-kpi-value" style="font-size:17px">${escapeHtml(state.projectName || "未选择项目")}</strong>
        <span class="wb-kpi-foot">公钥掩码 · ${escapeHtml(state.maskedPublicKey)}</span>
      </div>
      <div class="wb-kpi-box">
        <span class="wb-kpi-label">证据链 6 项红绿灯体检</span>
        <strong class="wb-kpi-value" data-testid="onboarding-pass-summary">${escapeHtml(passSummary)}</strong>
        <span class="wb-kpi-foot">${diag ? `当前链路共 ${diag.observationCount} 个观测节点` : "支持一键发送探针或诊断历史链路"}</span>
      </div>
      <div class="wb-kpi-box">
        <span class="wb-kpi-label">国产模型百万单价防漏配</span>
        <strong class="wb-kpi-value">${presets.length || 5} 套标准模板</strong>
        <span class="wb-kpi-foot">自动除以 1,000,000 · 全分页去重</span>
      </div>
      <div class="wb-kpi-box">
        <span class="wb-kpi-label">数据集三桶配比守卫</span>
        <strong class="wb-kpi-value" style="font-size:18px">${escapeHtml(bucketSummary)}</strong>
        <span class="wb-kpi-foot">主干 50% · 边界 30% · 安全红线 20%</span>
      </div>
    </section>

    <section class="wb-section" aria-labelledby="sec-diagnose-title">
      <div class="wb-section-head">
        <div>
          <h2 class="wb-section-title" id="sec-diagnose-title">01. 证据链 6 项红绿灯实时体检器</h2>
          <p class="wb-section-desc">自动携带完整字段与游标翻页拉取调用树，精准拦截退出未刷盘、孤儿断链、单价 $0.00 漏配、密钥泄漏与实验空表问题。</p>
        </div>
        <div class="wb-topbar-actions">
          <button type="button" class="wb-btn" id="btn-send-probe">发送模拟探针链路</button>
          <button type="button" class="wb-btn wb-btn-primary" id="btn-run-diagnose">立即重新体检</button>
        </div>
      </div>

      <div class="wb-field-grid" style="margin-bottom:14px">
        <div class="wb-field">
          <label class="wb-label" for="sel-recent-trace">从当前项目最近链路快速选择</label>
          <select id="sel-recent-trace" class="wb-select">
            ${
              recentTraces.length > 0
                ? recentTraces
                    .map(
                      (t) =>
                        `<option value="${escapeHtml(t.traceId)}"${t.traceId === state.diagnose?.traceId ? " selected" : ""}>${escapeHtml(t.name)} · ${escapeHtml(t.traceId.slice(0, 10))} (${t.spanCount} 节点${t.experimentName ? ` · ${escapeHtml(t.experimentName)}` : ""})</option>`,
                    )
                    .join("")
                : `<option value="">当前项目暂无链路，可点击右上角发送模拟探针</option>`
            }
          </select>
        </div>
        <div class="wb-field">
          <label class="wb-label" for="inp-trace-id">或输入指定调用链路 ID</label>
          <input id="inp-trace-id" class="wb-input" type="text" value="${escapeHtml(state.selectedTraceId || state.diagnose?.traceId || "")}" placeholder="粘贴 32 位十六进制链路 ID" />
        </div>
      </div>

      ${
        diag
          ? `
        <div class="wb-meta-line" style="margin-bottom:12px">
          <span>当前诊断链路：<code>${escapeHtml(state.diagnose.traceId)}</code></span>
          <span aria-hidden="true">·</span>
          <span>根观测点：<code>${escapeHtml(diag.rootObservationId || "未捕获")}</code></span>
          <span aria-hidden="true">·</span>
          <a class="wb-inline-link" href="/project/${encodeURIComponent(state.projectId)}/traces/${encodeURIComponent(state.diagnose.traceId)}">在调用链路瀑布流中打开 →</a>
        </div>
        <div class="wb-check-list" data-testid="onboarding-check-list">
          ${diag.checks
            .map(
              (chk) => `
            <article class="wb-check-row" data-status="${escapeHtml(chk.status)}" data-check-id="${escapeHtml(chk.id)}">
              <div class="wb-check-header">
                <span class="wb-check-title">第 ${chk.index} 项 · ${escapeHtml(chk.title)}</span>
                <span class="${statusCssClass(chk.status)}">${statusLabelText(chk.status)}</span>
              </div>
              <div class="wb-check-desc">${escapeHtml(chk.summary)}</div>
              ${chk.fixGuide ? `<div class="wb-check-fix">修复指引：${escapeHtml(chk.fixGuide)}</div>` : ""}
              ${
                chk.id === "model_pricing" && Array.isArray(chk.unpricedModels) && chk.unpricedModels.length > 0
                  ? `<div><button type="button" class="wb-btn wb-btn-sm wb-btn-primary" data-fix-model="${escapeHtml(chk.unpricedModels[0])}">一键补齐 ${escapeHtml(chk.unpricedModels[0])} 单价</button></div>`
                  : ""
              }
            </article>
          `,
            )
            .join("")}
        </div>
      `
          : `<div class="wb-skeleton-card">当前项目尚无调用链路数据，请点击「发送模拟探针链路」或使用下方 16 行脚本跑入首条轨迹。</div>`
      }

      ${
        bucket
          ? `
        <div style="margin-top:16px;padding-top:14px;border-top:1px solid #f2f3f5">
          <div class="wb-meta-line">
            <strong>数据集 50 / 30 / 20 防劣化分桶守卫（${escapeHtml(bucket.datasetName || "默认评测集")} · 共 ${bucket.total} 题）</strong>
            <span aria-hidden="true">·</span>
            <span class="${statusCssClass(bucket.status === "pass" ? "pass" : "warn")}">${bucket.healthy ? "配比均衡" : "建议关注分桶"}</span>
          </div>
          <p class="wb-section-desc" style="margin-top:4px">${escapeHtml(bucket.advice)}</p>
        </div>
      `
          : ""
      }
    </section>

    <div class="wb-grid-2">
      <section class="wb-section" aria-labelledby="sec-bootstrap-title">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title" id="sec-bootstrap-title">02. 单接口幂等冷启动向导</h2>
            <p class="wb-section-desc">一键幂等对齐五维评分契约、P0 安全红线复核队列与 5 套主流国产模型计价规则。</p>
          </div>
          <div class="wb-segmented" role="tablist" aria-label="冷启动目标模式">
            <button type="button" class="wb-seg-btn${state.bootstrapMode === "existing" ? " is-active" : ""}" data-boot-mode="existing">对齐当前项目</button>
            <button type="button" class="wb-seg-btn${state.bootstrapMode === "create" ? " is-active" : ""}" data-boot-mode="create">新建评测项目</button>
          </div>
        </div>

        ${
          state.bootstrapMode === "create"
            ? `
          <div class="wb-field" style="margin-bottom:12px">
            <label class="wb-label" for="inp-new-project-name">新建评测项目名称（同名自动幂等复用）</label>
            <input id="inp-new-project-name" class="wb-input" type="text" value="${escapeHtml(state.newProjectName)}" placeholder="例如：订单履约智能体准入评测" />
          </div>
        `
            : `
          <div class="wb-meta-line" style="margin-bottom:12px">
            <span>目标项目：<strong>${escapeHtml(state.projectName)}</strong></span>
            <span aria-hidden="true">·</span>
            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">
              <input type="checkbox" id="chk-rotate-key" ${state.rotateKey ? "checked" : ""} />
              <span>轮换并重新签发单条接入密钥（默认保留原密钥不新增残留）</span>
            </label>
          </div>
        `
        }

        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <button type="button" class="wb-btn wb-btn-primary" id="btn-run-bootstrap">执行一键幂等冷启动</button>
          <span class="wb-section-desc">包含：5 项评分配置 · P0 红线复核队列 · 国产模型标准单价</span>
        </div>

        ${
          state.bootstrapResult
            ? `
          <div class="wb-code-panel" style="margin-top:14px" data-testid="bootstrap-result-box">
            <div class="wb-code-toolbar">
              <span class="wb-status-pass">冷启动完成 · 项目「${escapeHtml(state.bootstrapResult.project.name)}」已就绪（扫描模型 ${state.bootstrapResult.models?.scannedTotal ?? 0} 条）</span>
              ${
                state.bootstrapResult.credentials?.envSnippet
                  ? `<button type="button" class="wb-btn wb-btn-sm" id="btn-copy-boot-env">复制环境变量</button>`
                  : ""
              }
            </div>
            <pre class="wb-code-pre">${escapeHtml(
              state.bootstrapResult.credentials?.envSnippet ||
                `# ${state.bootstrapResult.credentials?.note || "五维评分、P0 复核队列与国产模型单价已完成幂等对齐"}\nTREE_EVAL_HOST=${boot.publicOrigin}\nTREE_EVAL_PUBLIC_KEY=${state.bootstrapResult.credentials?.maskedPublicKey || state.maskedPublicKey}`,
            )}</pre>
          </div>
        `
            : ""
        }
      </section>

      <section class="wb-section" aria-labelledby="sec-pricing-title">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title" id="sec-pricing-title">03. 国产模型百万 Token 单价换算器</h2>
            <p class="wb-section-desc">按国内官网习惯直填「元 / 百万 Token」，自动除以 1,000,000 并遍历全部分页去重写入平台计价表。</p>
          </div>
          <div class="wb-segmented" role="group" aria-label="计价录入币种">
            <button type="button" class="wb-seg-btn${state.pricingCurrency === "CNY" ? " is-active" : ""}" data-price-cur="CNY">¥ 人民币 / 百万</button>
            <button type="button" class="wb-seg-btn${state.pricingCurrency === "USD" ? " is-active" : ""}" data-price-cur="USD">$ 美元 / 百万</button>
          </div>
        </div>
        <div class="wb-notice" style="margin-bottom:12px;line-height:1.6">
          <strong>为什么需要：</strong>开源底座默认只内置海外模型价格表，不认识 DeepSeek、Kimi、Qwen、GLM、Doubao 等国产模型名称，跑完实验费用会静默显示 $0.00；且原生后台要求按「单 Token 美元小数（如 $0.000002）」反直觉录入。在此直接按国内官网习惯填「元 / 百万 Token」，自动折算写入平台计价表，总览看板与准入体检单即可算出真实人民币与美元成本。
        </div>

        <div class="wb-field-grid" style="margin-bottom:12px">
          <div class="wb-field">
            <label class="wb-label" for="sel-model-preset">主流国产模型预设</label>
            <select id="sel-model-preset" class="wb-select">
              ${presets
                .map(
                  (p) =>
                    `<option value="${escapeHtml(p.id)}"${p.id === state.selectedModelPreset ? " selected" : ""}>${escapeHtml(p.label)}</option>`,
                )
                .join("")}
              <option value="__custom__"${state.selectedModelPreset === "__custom__" ? " selected" : ""}>自定义模型名称</option>
            </select>
          </div>
          <div class="wb-field">
            <label class="wb-label" for="inp-model-name">写入模型标识名</label>
            <input id="inp-model-name" class="wb-input" type="text" value="${escapeHtml(state.customModelName)}" />
          </div>
        </div>

        <div class="wb-field-grid" style="margin-bottom:12px">
          <div class="wb-field">
            <label class="wb-label" for="inp-price-in">输入单价（${state.pricingCurrency === "CNY" ? "¥" : "$"} / 百万 Token）</label>
            <input id="inp-price-in" class="wb-input" type="number" step="0.01" min="0" value="${escapeHtml(state.inputPerMillion)}" />
          </div>
          <div class="wb-field">
            <label class="wb-label" for="inp-price-out">输出单价（${state.pricingCurrency === "CNY" ? "¥" : "$"} / 百万 Token）</label>
            <input id="inp-price-out" class="wb-input" type="number" step="0.01" min="0" value="${escapeHtml(state.outputPerMillion)}" />
          </div>
          <div class="wb-field">
            <label class="wb-label" for="inp-fx-rate">折算汇率（¥ / $）</label>
            <input id="inp-fx-rate" class="wb-input" type="number" step="0.05" min="1" value="${escapeHtml(state.pricingFxRate)}" />
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div class="wb-meta-line" data-testid="per-token-preview">
            <span>折算落库单 Token 价：输入 <code>$${perToken.inUsd}</code></span>
            <span aria-hidden="true">·</span>
            <span>输出 <code>$${perToken.outUsd}</code></span>
          </div>
          <button type="button" class="wb-btn wb-btn-primary" id="btn-save-model-price">保存模型单价</button>
        </div>
        ${state.pricingNotice ? `<div class="wb-notice" style="margin-top:10px" data-testid="pricing-save-notice">${escapeHtml(state.pricingNotice)}</div>` : ""}
      </section>
    </div>

    <section class="wb-section" aria-labelledby="sec-sdk-title">
      <div class="wb-section-head">
        <div>
          <h2 class="wb-section-title" id="sec-sdk-title">04. 双语言零依赖单文件 SDK 与 AI 编程助手接入中心</h2>
          <p class="wb-section-desc">直接复用仓库实测通过的单文件探针（内置密钥与评分备注自动脱敏、6 项实验属性自动对齐与退出强制刷盘）。</p>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <div class="wb-segmented" role="group" aria-label="开发语言切换">
            <button type="button" class="wb-seg-btn${state.selectedLang === "node" ? " is-active" : ""}" data-sdk-lang="node">Node.js 20+</button>
            <button type="button" class="wb-seg-btn${state.selectedLang === "python" ? " is-active" : ""}" data-sdk-lang="python">Python 3.10+</button>
          </div>
          <select id="sel-sdk-dataset" class="wb-select" style="width:230px" aria-label="定制目标数据集名称">
            ${
              datasets.length > 0
                ? datasets
                    .map(
                      (d) =>
                        `<option value="${escapeHtml(d.name)}"${d.name === state.selectedDatasetName ? " selected" : ""}>数据集：${escapeHtml(d.name)}</option>`,
                    )
                    .join("")
                : `<option value="${escapeHtml(state.selectedDatasetName)}">数据集：${escapeHtml(state.selectedDatasetName)}</option>`
            }
          </select>
        </div>
      </div>

      <div class="wb-code-panel">
        <div class="wb-code-toolbar">
          <div class="wb-segmented" role="tablist" aria-label="接入代码模板类型">
            <button type="button" role="tab" aria-selected="${state.selectedTab === "runner"}" class="wb-seg-btn${state.selectedTab === "runner" ? " is-active" : ""}" data-sdk-tab="runner">16 行实验跑测脚本</button>
            <button type="button" role="tab" aria-selected="${state.selectedTab === "decorator"}" class="wb-seg-btn${state.selectedTab === "decorator" ? " is-active" : ""}" data-sdk-tab="decorator">三节点旁路装饰器</button>
            <button type="button" role="tab" aria-selected="${state.selectedTab === "sdk"}" class="wb-seg-btn${state.selectedTab === "sdk" ? " is-active" : ""}" data-sdk-tab="sdk">单文件零依赖 SDK</button>
            <button type="button" role="tab" aria-selected="${state.selectedTab === "prompt"}" class="wb-seg-btn${state.selectedTab === "prompt" ? " is-active" : ""}" data-sdk-tab="prompt">AI 助手一键接入提示词</button>
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <button type="button" class="wb-btn wb-btn-sm" id="btn-copy-sdk" data-testid="btn-copy-sdk">复制代码</button>
            <button type="button" class="wb-btn wb-btn-sm" id="btn-download-sdk">下载 ${escapeHtml(artifact.filename)}</button>
          </div>
        </div>
        <pre class="wb-code-pre" data-testid="onboarding-code-preview">${escapeHtml(artifact.code)}</pre>
      </div>
    </section>

    <section class="wb-section" aria-labelledby="sec-gateway-title">
      <div class="wb-section-head">
        <div>
          <h2 class="wb-section-title" id="sec-gateway-title">05. 外部模型网关连通性与容器 SSRF 白名单对齐自检</h2>
          <p class="wb-section-desc">前置诊断企业内网代理 DNS 私网拦截、Web 与 Worker 双容器环境变量漂移及专属网关请求头 403 拒绝问题。</p>
        </div>
        <button type="button" class="wb-btn" id="btn-check-gateway">执行网关配置自检</button>
      </div>
      <div class="wb-notice" style="margin-bottom:12px;line-height:1.6">
        <strong>为什么需要：</strong>国内团队接入私有化大模型或企业内网代理时，容器默认安全防护会拦截内网地址；且常因 Web 与 Worker 双容器白名单漏配，出现「网页点测试连接成功、后台自动评分却静默失败」的排障死角。在此填入网关地址即可一键前置排雷。
      </div>

      <div class="wb-field-grid">
        <div class="wb-field">
          <label class="wb-label" for="inp-gw-url">外部模型网关地址</label>
          <input id="inp-gw-url" class="wb-input" type="url" value="${escapeHtml(state.gatewayEndpoint)}" />
        </div>
        <div class="wb-field">
          <label class="wb-label" for="inp-gw-web">Web 容器允许域名列表</label>
          <input id="inp-gw-web" class="wb-input" type="text" value="${escapeHtml(state.gatewayWebHost)}" />
        </div>
        <div class="wb-field">
          <label class="wb-label" for="inp-gw-worker">Worker 容器允许域名列表</label>
          <input id="inp-gw-worker" class="wb-input" type="text" value="${escapeHtml(state.gatewayWorkerHost)}" />
        </div>
        <div class="wb-field">
          <label class="wb-label" for="inp-gw-headers">自定义请求头键名（逗号分隔）</label>
          <input id="inp-gw-headers" class="wb-input" type="text" value="${escapeHtml(state.gatewayHeaders)}" placeholder="例如：User-Agent" />
        </div>
      </div>

      ${
        state.gatewayReport
          ? `
        <div class="wb-notice" style="margin-top:12px" data-testid="gateway-check-result">
          <div class="wb-meta-line">
            <strong class="${statusCssClass(state.gatewayReport.status)}">自检结论：${statusLabelText(state.gatewayReport.status)}</strong>
            <span aria-hidden="true">·</span>
            <span>${escapeHtml(state.gatewayReport.summary)}</span>
          </div>
          ${
            state.gatewayReport.recommendations?.length
              ? `<div style="margin-top:6px;color:#4e5969">${escapeHtml(state.gatewayReport.recommendations.join(" "))}</div>`
              : ""
          }
        </div>
      `
          : ""
      }
    </section>
  `;

  bindEvents();
}

function applyModelPreset(presetId) {
  state.selectedModelPreset = presetId;
  const presets = state.templates?.pricingTemplates || [];
  const found = presets.find((p) => p.id === presetId);
  if (found) {
    state.customModelName = found.modelName;
    state.inputPerMillion = state.pricingCurrency === "USD" ? found.usdInputPerMillion : found.cnyInputPerMillion;
    state.outputPerMillion = state.pricingCurrency === "USD" ? found.usdOutputPerMillion : found.cnyOutputPerMillion;
  }
}

function bindEvents() {
  mount.querySelector("#sel-recent-trace")?.addEventListener("change", async (e) => {
    state.selectedTraceId = e.target.value;
    await refreshDiagnose(state.selectedTraceId);
  });

  mount.querySelector("#inp-trace-id")?.addEventListener("input", (e) => {
    state.selectedTraceId = e.target.value.trim();
  });

  mount.querySelector("#btn-run-diagnose")?.addEventListener("click", async () => {
    await refreshDiagnose(state.selectedTraceId);
  });

  mount.querySelector("#btn-send-probe")?.addEventListener("click", async () => {
    try {
      state.errorMessage = "";
      state.busyMessage = "正在发送四节点标准探针链路并等待落盘体检…";
      render();
      const res = await apiFetch("/workbench/api/onboarding/probe-trace", {
        method: "POST",
        body: {
          projectId: state.projectId,
          datasetName: state.selectedDatasetName,
        },
      });
      state.selectedTraceId = res.traceId;
      state.busyMessage = "";
      await refreshDiagnose(res.traceId);
    } catch (err) {
      state.busyMessage = "";
      state.errorMessage = err.message;
      render();
    }
  });

  mount.querySelectorAll("[data-fix-model]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const modelName = btn.getAttribute("data-fix-model");
      if (!modelName) return;
      state.customModelName = modelName;
      await saveModelPrice(modelName);
      await refreshDiagnose(state.selectedTraceId);
    });
  });

  mount.querySelectorAll("[data-boot-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.bootstrapMode = btn.getAttribute("data-boot-mode");
      render();
    });
  });

  mount.querySelector("#inp-new-project-name")?.addEventListener("input", (e) => {
    state.newProjectName = e.target.value;
  });

  mount.querySelector("#chk-rotate-key")?.addEventListener("change", (e) => {
    state.rotateKey = Boolean(e.target.checked);
  });

  mount.querySelector("#btn-run-bootstrap")?.addEventListener("click", async () => {
    try {
      state.errorMessage = "";
      if (state.bootstrapMode === "create" && !state.newProjectName.trim()) {
        state.errorMessage = "请输入新建评测项目的名称";
        render();
        return;
      }
      state.busyMessage = "正在执行幂等冷启动（对齐五维评分、P0 复核队列与国产模型单价）…";
      render();
      const payload =
        state.bootstrapMode === "create"
          ? {
              projectName: state.newProjectName.trim(),
              currency: state.pricingCurrency,
              fxRate: state.pricingFxRate,
            }
          : {
              projectId: state.projectId,
              rotateKey: state.rotateKey,
              currency: state.pricingCurrency,
              fxRate: state.pricingFxRate,
            };
      const res = await apiFetch("/workbench/api/bootstrap", {
        method: "POST",
        body: payload,
      });
      state.bootstrapResult = res;
      state.busyMessage = "";
      if (res.project?.id && res.project.id !== state.projectId) {
        state.projectId = res.project.id;
        state.projectName = res.project.name;
        const select = document.getElementById("wb-project-select");
        if (select && ![...select.options].some((o) => o.value === res.project.id)) {
          const opt = document.createElement("option");
          opt.value = res.project.id;
          opt.textContent = res.project.name;
          select.appendChild(opt);
        }
        if (select) select.value = res.project.id;
      }
      if (res.credentials?.maskedPublicKey) {
        state.maskedPublicKey = res.credentials.maskedPublicKey;
      }
      await refreshDiagnose(state.selectedTraceId);
    } catch (err) {
      state.busyMessage = "";
      state.errorMessage = err.message;
      render();
    }
  });

  mount.querySelector("#btn-copy-boot-env")?.addEventListener("click", (e) => {
    const snippet = state.bootstrapResult?.credentials?.envSnippet || "";
    copyToClipboard(snippet, e.currentTarget, "已复制环境变量", "复制环境变量");
  });

  mount.querySelectorAll("[data-price-cur]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.pricingCurrency = btn.getAttribute("data-price-cur");
      applyModelPreset(state.selectedModelPreset);
      render();
    });
  });

  mount.querySelector("#sel-model-preset")?.addEventListener("change", (e) => {
    applyModelPreset(e.target.value);
    render();
  });

  mount.querySelector("#inp-model-name")?.addEventListener("input", (e) => {
    state.customModelName = e.target.value;
    state.selectedModelPreset = "__custom__";
  });

  mount.querySelector("#inp-price-in")?.addEventListener("input", (e) => {
    state.inputPerMillion = e.target.value;
    const previewEl = mount.querySelector('[data-testid="per-token-preview"]');
    if (previewEl) {
      const p = computePreviewPerToken();
      previewEl.innerHTML = `<span>折算落库单 Token 价：输入 <code>$${p.inUsd}</code></span><span aria-hidden="true">·</span><span>输出 <code>$${p.outUsd}</code></span>`;
    }
  });

  mount.querySelector("#inp-price-out")?.addEventListener("input", (e) => {
    state.outputPerMillion = e.target.value;
    const previewEl = mount.querySelector('[data-testid="per-token-preview"]');
    if (previewEl) {
      const p = computePreviewPerToken();
      previewEl.innerHTML = `<span>折算落库单 Token 价：输入 <code>$${p.inUsd}</code></span><span aria-hidden="true">·</span><span>输出 <code>$${p.outUsd}</code></span>`;
    }
  });

  mount.querySelector("#inp-fx-rate")?.addEventListener("input", (e) => {
    state.pricingFxRate = Number(e.target.value) || 7.2;
    const previewEl = mount.querySelector('[data-testid="per-token-preview"]');
    if (previewEl) {
      const p = computePreviewPerToken();
      previewEl.innerHTML = `<span>折算落库单 Token 价：输入 <code>$${p.inUsd}</code></span><span aria-hidden="true">·</span><span>输出 <code>$${p.outUsd}</code></span>`;
    }
  });

  mount.querySelector("#btn-save-model-price")?.addEventListener("click", async () => {
    await saveModelPrice(state.customModelName);
  });

  mount.querySelectorAll("[data-sdk-lang]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedLang = btn.getAttribute("data-sdk-lang");
      render();
    });
  });

  mount.querySelectorAll("[data-sdk-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedTab = btn.getAttribute("data-sdk-tab");
      render();
    });
  });

  mount.querySelector("#sel-sdk-dataset")?.addEventListener("change", async (e) => {
    state.selectedDatasetName = e.target.value;
    await refreshTemplates();
    await refreshDiagnose(state.selectedTraceId);
  });

  mount.querySelector("#btn-copy-sdk")?.addEventListener("click", (e) => {
    const art = getActiveCodeArtifact();
    copyToClipboard(art.code, e.currentTarget, "已复制", "复制代码");
  });

  mount.querySelector("#btn-download-sdk")?.addEventListener("click", () => {
    const art = getActiveCodeArtifact();
    triggerTextDownload(art.filename, art.code);
  });

  mount.querySelector("#inp-gw-url")?.addEventListener("input", (e) => {
    state.gatewayEndpoint = e.target.value;
  });
  mount.querySelector("#inp-gw-web")?.addEventListener("input", (e) => {
    state.gatewayWebHost = e.target.value;
  });
  mount.querySelector("#inp-gw-worker")?.addEventListener("input", (e) => {
    state.gatewayWorkerHost = e.target.value;
  });
  mount.querySelector("#inp-gw-headers")?.addEventListener("input", (e) => {
    state.gatewayHeaders = e.target.value;
  });

  mount.querySelector("#btn-check-gateway")?.addEventListener("click", async () => {
    try {
      state.errorMessage = "";
      const res = await apiFetch("/workbench/api/onboarding/gateway-check", {
        method: "POST",
        body: {
          projectId: state.projectId,
          endpointUrl: state.gatewayEndpoint,
          webWhitelistedHost: state.gatewayWebHost,
          workerWhitelistedHost: state.gatewayWorkerHost,
          whitelistedIpSegments: state.gatewayIpSegments,
          extraHeaderKeys: state.gatewayHeaders
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          skipDnsLookup: false,
        },
      });
      state.gatewayReport = res.check;
      render();
    } catch (err) {
      state.errorMessage = err.message;
      render();
    }
  });
}

async function saveModelPrice(modelName) {
  const cleanName = String(modelName || "").trim();
  if (!cleanName) {
    state.errorMessage = "请输入有效的模型名称";
    render();
    return;
  }
  try {
    state.errorMessage = "";
    const res = await apiFetch("/workbench/api/models/upsert", {
      method: "POST",
      body: {
        projectId: state.projectId,
        currency: state.pricingCurrency,
        fxRate: state.pricingFxRate,
        replaceCustomModels: true,
        items: [
          {
            modelName: cleanName,
            inputPerMillion: Number(state.inputPerMillion) || 0,
            outputPerMillion: Number(state.outputPerMillion) || 0,
            currency: state.pricingCurrency,
            fxRate: state.pricingFxRate,
          },
        ],
      },
    });
    const first = res.results?.[0];
    state.pricingNotice = `已遍历 ${res.scannedTotal} 条模型定义完成对齐：${cleanName} 单 Token 输入 $${Number(first?.inputPrice || 0).toFixed(8)} / 输出 $${Number(first?.outputPrice || 0).toFixed(8)}。`;
    render();
  } catch (err) {
    state.errorMessage = err.message;
    render();
  }
}

async function refreshTemplates() {
  const qs = new URLSearchParams();
  if (state.projectId) qs.set("projectId", state.projectId);
  if (state.selectedDatasetName) qs.set("datasetName", state.selectedDatasetName);
  const res = await apiFetch(`/workbench/api/onboarding/templates?${qs.toString()}`);
  state.templates = res;
  if (res.maskedPublicKey) state.maskedPublicKey = res.maskedPublicKey;
}

async function refreshDiagnose(traceId = "") {
  if (!state.projectId) {
    render();
    return;
  }
  const qs = new URLSearchParams({ projectId: state.projectId, fxRate: String(state.pricingFxRate) });
  if (traceId) qs.set("traceId", traceId);
  if (state.selectedDatasetName) qs.set("datasetName", state.selectedDatasetName);
  const res = await apiFetch(`/workbench/api/onboarding/diagnose?${qs.toString()}`);
  state.diagnose = res;
  if (res.traceId) state.selectedTraceId = res.traceId;
  if (res.maskedPublicKey) state.maskedPublicKey = res.maskedPublicKey;
  if (res.selectedDataset?.name && res.selectedDataset.name !== state.selectedDatasetName) {
    state.selectedDatasetName = res.selectedDataset.name;
    try {
      await refreshTemplates();
    } catch (tplErr) {
      state.errorMessage = tplErr.message || "加载接入代码模板失败";
    }
  }
  render();
}

async function init() {
  const results = await Promise.allSettled([
    refreshTemplates(),
    state.projectId ? refreshDiagnose(state.selectedTraceId) : Promise.resolve(),
  ]);
  const errors = results
    .filter((r) => r.status === "rejected")
    .map((r) => r.reason?.message || "加载工作台数据失败")
    .filter(Boolean);
  if (errors.length > 0) {
    state.errorMessage = errors.join("；");
  }
  render();
}

init();
