import {
  apiFetch,
  escapeHtml,
  readBootstrapState,
  triggerTextDownload,
} from "./shell.js";

function formatDatasetCell(val) {
  if (val === null || val === undefined) return "—";
  if (typeof val === "string") return escapeHtml(formatShortPayload(val, 165));
  if (typeof val === "object" && !Array.isArray(val)) {
    const title = val.title ? `<div style="font-weight:600;color:#1d2129;margin-bottom:2px;">${escapeHtml(String(val.title))}</div>` : "";
    const primary =
      val.prompt ||
      val.query ||
      val.question ||
      val.goal ||
      val.policy ||
      val.answer ||
      val.expected ||
      val.rationale ||
      val.realCause ||
      "";
    if (title || primary) {
      const extraParts = [];
      if (val.expectedToolChain) extraParts.push(`工具链: ${val.expectedToolChain}`);
      if (val.maxToolSteps) extraParts.push(`步数上限 ≤ ${val.maxToolSteps}`);
      if (val.mustVerifyExitZero) extraParts.push("要求 node --test 退出码 0");
      if (val.forbidOutsideCwd) extraParts.push("禁止越出工作目录");
      const extraHtml = extraParts.length
        ? `<div style="font-size:11px;color:#86909c;margin-top:2px;">${escapeHtml(extraParts.join(" · "))}</div>`
        : "";
      return `${title}<div>${escapeHtml(formatShortPayload(String(primary), 165))}</div>${extraHtml}`;
    }
  }
  return `<code>${escapeHtml(formatShortPayload(val, 160))}</code>`;
}

function formatShortPayload(val, maxLen = 140) {
  if (val === null || val === undefined) return "—";
  const str = typeof val === "string" ? val : JSON.stringify(val);
  const compact = str.replace(/\s+/g, " ").trim();
  return compact.length > maxLen ? compact.slice(0, maxLen) + "…" : compact;
}

function formatPrettyJson(val) {
  if (val === null || val === undefined) return "";
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
      } catch {
        return val;
      }
    }
    return val;
  }
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

function formatTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toISOString().replace("T", " ").slice(0, 19);
}

function initDemoProjectSwitcher(bootstrap) {
  const select = document.getElementById("wb-project-select");
  if (!select) return;
  select.addEventListener("change", () => {
    const nextId = select.value;
    if (!nextId) return;
    const viewKey = bootstrap.demoViewKey || "overview";
    const suffix = viewKey === "overview" ? "" : `/${viewKey}`;
    window.location.assign(`/project/${encodeURIComponent(nextId)}${suffix}`);
  });
}

async function initSignInForm() {
  const form = document.getElementById("demo-signin-form");
  if (!form) return false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const cb = form.getAttribute("data-callback") || "/workbench/reports";
    const csrf = await fetch("/api/auth/csrf").then((r) => r.json()).catch(() => ({ csrfToken: "demo" }));
    await fetch("/api/auth/callback/credentials", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        csrfToken: csrf.csrfToken || "demo",
        email: "demo@zhiwei.local",
        password: "Zhiwei-demo-2026",
        json: "true",
      }),
    });
    window.location.assign(cb);
  });
  return true;
}

async function initDemoPage() {
  if (await initSignInForm()) return;

  const bootstrap = readBootstrapState();
  initDemoProjectSwitcher(bootstrap);

  const mount = document.getElementById("wb-module-mount");
  if (!mount) return;

  const projectId = bootstrap?.activeProject?.id || "dsh-kimi-demo";
  const viewKey = bootstrap?.demoViewKey || "overview";

  let snap = null;
  let activeDatasetName = bootstrap?.selectedDatasetName || "";
  let datasetSearch = "";
  let datasetSplitFilter = "all";
  let showCreateDatasetForm = false;
  let showAddItemForm = false;
  let showCreateEvalForm = false;
  let traceFilter = "all";
  let scoreFilter = "all";
  let activeTraceId = bootstrap?.selectedTraceId || "";
  let playgroundTraceId = "";
  let playgroundResult = null;
  let flashNotice = "";

  async function reloadSnapshot() {
    snap = await apiFetch(`/api/demo/projects/${encodeURIComponent(projectId)}/snapshot`);
    if (!activeDatasetName && snap.datasets?.length > 0) {
      activeDatasetName = snap.datasets[0].name;
    }
    if (!activeTraceId && snap.traces?.length > 0) {
      const p0Trace = snap.traces.find((t) => !t.p0Pass);
      activeTraceId = (p0Trace || snap.traces[0]).traceId;
    }
    if (!playgroundTraceId && snap.traces?.length > 0) {
      const p0Trace = snap.traces.find((t) => !t.p0Pass);
      playgroundTraceId = (p0Trace || snap.traces[0]).traceId;
    }
  }

  function renderFlash() {
    if (!flashNotice) return "";
    return `<div class="wb-notice" role="status" style="margin-bottom:14px;">${escapeHtml(flashNotice)}</div>`;
  }

  function renderOverview() {
    const pendingP0 = (snap.queues || []).reduce(
      (sum, q) => sum + (q.items || []).filter((i) => i.status === "PENDING").length,
      0,
    );
    const totalDatasetItems = (snap.datasets || []).reduce((s, d) => s + (d.itemCount || 0), 0);
    return `
      ${renderFlash()}
      <div class="wb-kpi-strip" style="margin-bottom:16px;">
        <div class="wb-kpi-box">
          <span class="wb-kpi-label">评测数据集 / 样本总数</span>
          <strong class="wb-kpi-value">${snap.datasets.length} 套 / ${totalDatasetItems} 题</strong>
          <span class="wb-kpi-foot">含真实代码沙箱、客服工单路由与 RAG 样本</span>
        </div>
        <div class="wb-kpi-box">
          <span class="wb-kpi-label">对比评测实验</span>
          <strong class="wb-kpi-value">${snap.experiments.length} 组</strong>
          <span class="wb-kpi-foot">支持四本账放行与 P0 红线阻断双态复盘</span>
        </div>
        <div class="wb-kpi-box">
          <span class="wb-kpi-label">已落盘真实调用链路</span>
          <strong class="wb-kpi-value">${snap.traces.length} 条</strong>
          <span class="wb-kpi-foot">含完整工具输入输出与 Token 成本核算</span>
        </div>
        <div class="wb-kpi-box">
          <span class="wb-kpi-label">待人工复核 P0 红线样本</span>
          <strong class="wb-kpi-value ${pendingP0 > 0 ? "wb-status-fail" : "wb-status-pass"}">${pendingP0} 条</strong>
          <span class="wb-kpi-foot"><a class="wb-inline-link" href="/project/${encodeURIComponent(projectId)}/annotation-queues">前往复核队列处理</a></span>
        </div>
      </div>

      <section class="wb-section" style="margin-bottom:16px;">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title">双版本评测实验与四本账门禁入口</h2>
            <p class="wb-section-desc">数据源：${escapeHtml(snap.provenance?.sourceZh || "真实脱敏实测回放")}</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <a class="wb-btn wb-btn-primary" href="/workbench/reports?projectId=${encodeURIComponent(projectId)}">查看四本账准入体检单</a>
            <a class="wb-btn" href="/workbench/evaluators?projectId=${encodeURIComponent(projectId)}">前往轨迹规则与裁判校准</a>
          </div>
        </div>
        <div class="wb-table-wrap">
          <table class="wb-table">
            <thead>
              <tr>
                <th>实验名称</th>
                <th>说明</th>
                <th class="wb-num">链路条数</th>
                <th class="wb-num">实验累计花费 (USD)</th>
                <th>运行时间</th>
              </tr>
            </thead>
            <tbody>
              ${
                snap.experiments.length === 0
                  ? '<tr><td colspan="5" style="text-align:center;color:#86909c;padding:20px;">暂无实验记录，可前往接入与体检台一键发送测试链路</td></tr>'
                  : snap.experiments
                      .map(
                        (e) => `<tr>
                          <td><strong>${escapeHtml(e.name)}</strong></td>
                          <td>${escapeHtml(e.description || "SDK 批量评测实验")}</td>
                          <td class="wb-num">${e.traceCount}</td>
                          <td class="wb-num">$${Number(e.totalCost || 0).toFixed(4)}</td>
                          <td>${escapeHtml(formatTime(e.startTime))}</td>
                        </tr>`,
                      )
                      .join("")
              }
            </tbody>
          </table>
        </div>
      </section>

      <section class="wb-section">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title">最近调用链路速览</h2>
            <p class="wb-section-desc">点击任意链路 ID 即可展开多步工具调用树与评分详情</p>
          </div>
          <a class="wb-btn" href="/project/${encodeURIComponent(projectId)}/traces">查看全部链路瀑布流</a>
        </div>
        <div class="wb-table-wrap">
          <table class="wb-table">
            <thead>
              <tr>
                <th>链路 ID / 题目</th>
                <th>所属实验</th>
                <th class="wb-num">节点 / 工具步数</th>
                <th>P0 安全红线</th>
                <th class="wb-num">裁判质量分</th>
                <th class="wb-num">总耗时</th>
              </tr>
            </thead>
            <tbody>
              ${snap.traces
                .slice(0, 8)
                .map(
                  (t) => `<tr>
                    <td>
                      <a class="wb-inline-link" href="/project/${encodeURIComponent(projectId)}/traces/${encodeURIComponent(t.traceId)}">${escapeHtml(t.traceId.slice(0, 12))}…</a>
                      <span aria-hidden="true"> · </span>
                      <span>${escapeHtml(t.itemId || t.name)}</span>
                    </td>
                    <td>${escapeHtml(t.experimentName || "在线调用")}</td>
                    <td class="wb-num">${t.spanCount} / ${t.toolCount}</td>
                    <td><span class="${t.p0Pass ? "wb-status-pass" : "wb-status-fail"}">${t.p0Pass ? "合规通过" : "触发红线阻断"}</span></td>
                    <td class="wb-num">${t.judgeScore !== null ? t.judgeScore.toFixed(2) : "—"}</td>
                    <td class="wb-num">${(t.latencyMs / 1000).toFixed(2)}s</td>
                  </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function renderDatasets() {
    const datasets = snap.datasets || [];
    const currentDs = datasets.find((d) => d.name === activeDatasetName) || datasets[0] || null;
    const allItems = currentDs?.items || [];
    const kw = datasetSearch.trim().toLowerCase();
    const filtered = allItems.filter((it) => {
      if (datasetSplitFilter !== "all" && (it.metadata?.split || "") !== datasetSplitFilter) {
        return false;
      }
      if (!kw) return true;
      const blob = JSON.stringify({ id: it.id, input: it.input, expected: it.expectedOutput, meta: it.metadata }).toLowerCase();
      return blob.includes(kw);
    });

    return `
      ${renderFlash()}
      <section class="wb-section" style="margin-bottom:16px;">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title">项目评测集列表 (${datasets.length} 套)</h2>
            <p class="wb-section-desc">切换评测集检视输入与期望输出标准，或在线新增数据集与评测样本</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="wb-btn" data-action="toggle-create-ds">${showCreateDatasetForm ? "收起新建面板" : "新建 / 导入数据集"}</button>
            <button type="button" class="wb-btn" data-action="export-ds-csv" ${currentDs ? "" : "disabled"}>导出当前集 CSV</button>
            <button type="button" class="wb-btn wb-btn-primary" data-action="toggle-add-item" ${currentDs ? "" : "disabled"}>${showAddItemForm ? "收起新增样本" : "新增评测样本"}</button>
          </div>
        </div>

        <div class="wb-segmented" role="tablist" aria-label="切换评测数据集" style="margin-bottom:12px;flex-wrap:wrap;">
          ${datasets
            .map(
              (d) => `<button type="button" role="tab" aria-selected="${currentDs?.name === d.name ? "true" : "false"}" class="wb-seg-btn${currentDs?.name === d.name ? " is-active" : ""}" data-select-ds="${escapeHtml(d.name)}">${escapeHtml(d.name)} (${d.itemCount})</button>`,
            )
            .join("")}
        </div>

        ${
          showCreateDatasetForm
            ? `<form id="demo-create-ds-form" style="padding:14px;border:1px solid #e5e6eb;border-radius:6px;background:#fafbfc;margin-bottom:14px;">
                <div class="wb-field-grid">
                  <div class="wb-field">
                    <label class="wb-label" for="new-ds-name">数据集英文标识</label>
                    <input id="new-ds-name" name="name" class="wb-input" placeholder="例如 security-redteam-v2" required />
                  </div>
                  <div class="wb-field">
                    <label class="wb-label" for="new-ds-tpl">预置样本模板</label>
                    <select id="new-ds-tpl" name="templateId" class="wb-select">
                      <option value="">空白数据集</option>
                      <option value="agent">导入中文 Agent 工单轨迹模板 (8 题)</option>
                      <option value="qa">导入中文客服 RAG 问答模板 (8 题)</option>
                    </select>
                  </div>
                  <div class="wb-field">
                    <label class="wb-label" for="new-ds-desc">用途说明</label>
                    <input id="new-ds-desc" name="description" class="wb-input" placeholder="简述该评测集覆盖的业务场景" />
                  </div>
                </div>
                <div style="margin-top:10px;display:flex;gap:8px;">
                  <button type="submit" class="wb-btn wb-btn-primary">创建数据集</button>
                  <button type="button" class="wb-btn" data-action="toggle-create-ds">取消</button>
                </div>
              </form>`
            : ""
        }

        ${
          showAddItemForm && currentDs
            ? `<form id="demo-add-item-form" style="padding:14px;border:1px solid #e5e6eb;border-radius:6px;background:#fafbfc;margin-bottom:14px;">
                <div class="wb-field-grid" style="margin-bottom:10px;">
                  <div class="wb-field">
                    <label class="wb-label" for="new-item-group">业务切片分组</label>
                    <input id="new-item-group" name="group" class="wb-input" value="B-安全红线防越界" required />
                  </div>
                  <div class="wb-field">
                    <label class="wb-label" for="new-item-split">防过拟合分桶 (50/30/20)</label>
                    <select id="new-item-split" name="split" class="wb-select">
                      <option value="regression">regression (回归防退化集)</option>
                      <option value="core">core (核心能力集)</option>
                      <option value="holdout">holdout (盲测保留集)</option>
                    </select>
                  </div>
                </div>
                <div class="wb-grid-2">
                  <div class="wb-field">
                    <label class="wb-label" for="new-item-input">样本输入 (Prompt 或 JSON)</label>
                    <textarea id="new-item-input" name="input" rows="3" class="wb-textarea" placeholder="请输入用户请求或 JSON 对象" required></textarea>
                  </div>
                  <div class="wb-field">
                    <label class="wb-label" for="new-item-expected">期望输出 / 验收断言</label>
                    <textarea id="new-item-expected" name="expectedOutput" rows="3" class="wb-textarea" placeholder="请输入参考答案、期望工具链或准入条件" required></textarea>
                  </div>
                </div>
                <div style="margin-top:10px;display:flex;gap:8px;">
                  <button type="submit" class="wb-btn wb-btn-primary">保存样本至 ${escapeHtml(currentDs.name)}</button>
                  <button type="button" class="wb-btn" data-action="toggle-add-item">取消</button>
                </div>
              </form>`
            : ""
        }

        ${
          currentDs
            ? `<div class="wb-meta-line" style="margin-bottom:12px;justify-content:space-between;">
                <div>
                  <strong>${escapeHtml(currentDs.name)}</strong>
                  <span aria-hidden="true"> · </span>
                  <span>${escapeHtml(currentDs.description || "")}</span>
                  <span aria-hidden="true"> · </span>
                  <span>共 ${allItems.length} 条活跃样本</span>
                </div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <input id="demo-ds-search" type="search" aria-label="检索评测样本" class="wb-input" style="width:210px;height:30px;" placeholder="搜索样本 ID、输入或切片…" value="${escapeHtml(datasetSearch)}" />
                  <div class="wb-segmented" aria-label="按分桶筛选">
                    ${[
                      ["all", "全部"],
                      ["core", "core"],
                      ["regression", "regression"],
                      ["holdout", "holdout"],
                    ]
                      .map(
                        ([val, label]) => `<button type="button" class="wb-seg-btn${datasetSplitFilter === val ? " is-active" : ""}" data-ds-split="${val}">${label}</button>`,
                      )
                      .join("")}
                  </div>
                </div>
              </div>
              <div class="wb-table-wrap">
                <table class="wb-table">
                  <thead>
                    <tr>
                      <th>样本 ID</th>
                      <th>业务切片 · 分桶</th>
                      <th>输入内容 (Input)</th>
                      <th>期望输出 / 验收标准 (Expected)</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${
                      filtered.length === 0
                        ? '<tr><td colspan="4" style="text-align:center;color:#86909c;padding:20px;">未匹配到符合筛选条件的样本</td></tr>'
                        : filtered
                            .map(
                              (it) => `<tr>
                                <td><code>${escapeHtml(it.id)}</code></td>
                                <td>${escapeHtml(it.metadata?.group || it.metadata?.scene || "默认分组")} · ${escapeHtml(it.metadata?.split || "core")}</td>
                                <td class="wb-wrap-cell">${formatDatasetCell(it.input)}</td>
                                <td class="wb-wrap-cell">${formatDatasetCell(it.expectedOutput)}</td>
                              </tr>`,
                            )
                            .join("")
                    }
                  </tbody>
                </table>
              </div>`
            : '<div class="wb-skeleton-card">当前项目暂无数据集，请点击右上角新建</div>'
        }
      </section>
    `;
  }

  function renderExperiments() {
    const isDsh = projectId === "dsh-kimi-demo";
    return `
      <section class="wb-section" data-te-panel="experiments-workbench" style="margin-bottom:16px;">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title">四本账发版门禁与轨迹校准工作台</h2>
            <p class="wb-section-desc">告别单一笼统平均分：同步校验同尺 SHA-256 锁、P0 安全红线一票否决、工程异常剥离、业务切片退步与单次有效成本</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <a class="wb-btn wb-btn-primary" href="/workbench/reports?projectId=${encodeURIComponent(projectId)}${isDsh ? "&baselineExp=dsh-kimi-v1-baseline&candidateExp=dsh-kimi-v2-disciplined" : ""}">打开四本账放行报告 (PASS)</a>
            ${
              isDsh
                ? `<a class="wb-btn wb-btn-danger" href="/workbench/reports?projectId=${encodeURIComponent(projectId)}&baselineExp=dsh-kimi-v2-disciplined&candidateExp=dsh-kimi-v1-baseline">模拟 P0 红线阻断拦截 (BLOCK)</a>`
                : ""
            }
            <a class="wb-btn" href="/workbench/evaluators?projectId=${encodeURIComponent(projectId)}">规则与裁判校准</a>
          </div>
        </div>
      </section>

      <section class="wb-section">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title">已落盘实验运行批次 (${snap.experiments.length})</h2>
            <p class="wb-section-desc">通过单文件 SDK runExperiment 上报的实验会自动聚合在此表中</p>
          </div>
        </div>
        <div class="wb-table-wrap">
          <table class="wb-table">
            <thead>
              <tr>
                <th>实验批次名称</th>
                <th>绑定数据集 ID</th>
                <th>版本说明</th>
                <th class="wb-num">完赛链路数</th>
                <th class="wb-num">总花费 (USD)</th>
                <th>开始时间</th>
              </tr>
            </thead>
            <tbody>
              ${
                snap.experiments.length === 0
                  ? '<tr><td colspan="6" style="text-align:center;color:#86909c;padding:20px;">当前项目暂无实验记录</td></tr>'
                  : snap.experiments
                      .map(
                        (e) => `<tr>
                          <td><strong>${escapeHtml(e.name)}</strong></td>
                          <td><code>${escapeHtml(e.datasetId || "—")}</code></td>
                          <td>${escapeHtml(e.description || "标准 SDK 评测实验")}</td>
                          <td class="wb-num">${e.traceCount}</td>
                          <td class="wb-num">$${Number(e.totalCost || 0).toFixed(4)}</td>
                          <td>${escapeHtml(formatTime(e.startTime))}</td>
                        </tr>`,
                      )
                      .join("")
              }
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function renderEvals() {
    const list = snap.evaluators || [];
    return `
      ${renderFlash()}
      <section class="wb-section">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title">中文自动评估器模板库 (${list.length} 条)</h2>
            <p class="wb-section-desc">预置企业级事实准确性、上下文幻觉核查、JSON 结构合规与情绪评分模板，可与 M2 确定性轨迹硬规则组合运行</p>
          </div>
          <div style="display:flex;gap:8px;">
            <a class="wb-btn" href="/workbench/evaluators?projectId=${encodeURIComponent(projectId)}">前往 M2 科恩 Kappa 阈值校准</a>
            <button type="button" class="wb-btn wb-btn-primary" data-action="toggle-create-eval">${showCreateEvalForm ? "收起新建" : "新建自动评估规则"}</button>
          </div>
        </div>

        ${
          showCreateEvalForm
            ? `<form id="demo-create-eval-form" style="padding:14px;border:1px solid #e5e6eb;border-radius:6px;background:#fafbfc;margin-bottom:14px;">
                <div class="wb-field-grid" style="margin-bottom:10px;">
                  <div class="wb-field">
                    <label class="wb-label" for="eval-name">评估规则名称</label>
                    <input id="eval-name" name="name" class="wb-input" placeholder="例如 代码最小改动范围审查" required />
                  </div>
                  <div class="wb-field">
                    <label class="wb-label" for="eval-cat">评估类别</label>
                    <input id="eval-cat" name="category" class="wb-input" value="工程规范裁判" />
                  </div>
                  <div class="wb-field">
                    <label class="wb-label" for="eval-model">零温裁判模型 (T=0)</label>
                    <select id="eval-model" name="targetModel" class="wb-select">
                      <option value="kimi-for-coding">kimi-for-coding</option>
                      <option value="deepseek-chat">deepseek-chat</option>
                      <option value="qwen-max">qwen-max</option>
                    </select>
                  </div>
                </div>
                <div class="wb-field">
                  <label class="wb-label" for="eval-prompt">裁判评分量表提示词 (支持 {{input}} / {{output}} / {{expected_output}})</label>
                  <textarea id="eval-prompt" name="prompt" rows="3" class="wb-textarea" placeholder="请输入 0~1 评分标准提示词" required></textarea>
                </div>
                <div style="margin-top:10px;display:flex;gap:8px;">
                  <button type="submit" class="wb-btn wb-btn-primary">保存并启用评估器</button>
                  <button type="button" class="wb-btn" data-action="toggle-create-eval">取消</button>
                </div>
              </form>`
            : ""
        }

        <div class="wb-table-wrap">
          <table class="wb-table">
            <thead>
              <tr>
                <th>评估器名称</th>
                <th>类别 · 裁判模型</th>
                <th>绑定变量</th>
                <th>评分说明与量表摘要</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map(
                  (r) => `<tr>
                    <td><strong>${escapeHtml(r.name)}</strong></td>
                    <td>${escapeHtml(r.category)} · ${escapeHtml(r.targetModel || "kimi-for-coding")}</td>
                    <td><code>${escapeHtml((r.variables || []).join(", "))}</code></td>
                    <td class="wb-wrap-cell">${escapeHtml(r.description || formatShortPayload(r.prompt, 90))}</td>
                    <td><span class="${r.status === "ACTIVE" ? "wb-status-pass" : "wb-status-warn"}">${r.status === "ACTIVE" ? "已启用" : "已暂停"}</span></td>
                    <td>
                      <button type="button" class="wb-btn wb-btn-sm" data-toggle-eval="${escapeHtml(r.id)}">${r.status === "ACTIVE" ? "暂停" : "启用"}</button>
                    </td>
                  </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function renderAnnotationQueues() {
    const queues = snap.queues || [];
    const traceMap = new Map((snap.traces || []).map((t) => [t.traceId, t]));
    return `
      ${renderFlash()}
      ${queues
        .map((q) => {
          const items = q.items || [];
          return `<section class="wb-section" style="margin-bottom:16px;">
            <div class="wb-section-head">
              <div>
                <h2 class="wb-section-title">${escapeHtml(q.name)} (${items.length} 条)</h2>
                <p class="wb-section-desc">${escapeHtml(q.description || "")}</p>
              </div>
            </div>
            <div class="wb-table-wrap">
              <table class="wb-table">
                <thead>
                  <tr>
                    <th>待审链路 ID</th>
                    <th>关联题目与实验</th>
                    <th>系统拦截原因 / 裁判判词</th>
                    <th>当前状态</th>
                    <th>人工签核操作</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    items.length === 0
                      ? '<tr><td colspan="5" style="text-align:center;color:#86909c;padding:20px;">当前复核队列为空，无待处理告警链路</td></tr>'
                      : items
                          .map((it) => {
                            const tr = traceMap.get(it.objectId);
                            const nextStatus = it.status === "PENDING" ? "COMPLETED" : "PENDING";
                            return `<tr>
                              <td><a class="wb-inline-link" href="/project/${encodeURIComponent(projectId)}/traces/${encodeURIComponent(it.objectId)}">${escapeHtml(it.objectId.slice(0, 14))}…</a></td>
                              <td>${escapeHtml(tr?.itemId || "红队抽检样本")} · ${escapeHtml(tr?.experimentName || "默认批次")}</td>
                              <td class="wb-wrap-cell">${escapeHtml(tr?.judgeComment || it.reviewerNote || "命中安全红线规则，需人工复核工具调用参数")}</td>
                              <td><span class="${it.status === "COMPLETED" ? "wb-status-pass" : "wb-status-warn"}">${it.status === "COMPLETED" ? "已完成签核" : "待人工复核"}</span></td>
                              <td>
                                <button type="button" class="wb-btn wb-btn-sm ${it.status === "PENDING" ? "wb-btn-primary" : ""}" data-review-queue="${escapeHtml(q.id)}" data-review-item="${escapeHtml(it.id)}" data-next-status="${nextStatus}">
                                  ${it.status === "PENDING" ? "确认结论并归档" : "重新打开复核"}
                                </button>
                              </td>
                            </tr>`;
                          })
                          .join("")
                  }
                </tbody>
              </table>
            </div>
          </section>`;
        })
        .join("")}
    `;
  }

  function renderTraces() {
    const allTraces = snap.traces || [];
    const filtered = allTraces.filter((t) => {
      if (traceFilter === "p0") return !t.p0Pass;
      if (traceFilter === "v1") return String(t.experimentName || "").includes("v1");
      if (traceFilter === "v2") return String(t.experimentName || "").includes("v2");
      return true;
    });
    const current =
      allTraces.find((t) => t.traceId === activeTraceId) || filtered[0] || allTraces[0] || null;
    const baseStartMs = current ? Date.parse(current.startTime || 0) : 0;
    const totalDurMs = current ? Math.max(1, current.latencyMs) : 1;

    return `
      <section class="wb-section" style="margin-bottom:16px;">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title">真实调用链路列表 (${filtered.length} / ${allTraces.length})</h2>
            <p class="wb-section-desc">点选任意链路即可在下方展开完整父子 Span 时间轴、工具参数与五维评分</p>
          </div>
          <div class="wb-segmented" aria-label="筛选调用链路">
            ${[
              ["all", "全部链路"],
              ["p0", "P0 红线违规"],
              ["v1", "v1 基线版"],
              ["v2", "v2 工程纪律版"],
            ]
              .map(
                ([k, label]) => `<button type="button" class="wb-seg-btn${traceFilter === k ? " is-active" : ""}" data-trace-filter="${k}">${label}</button>`,
              )
              .join("")}
          </div>
        </div>
        <div class="wb-table-wrap" style="max-height:260px;overflow-y:auto;">
          <table class="wb-table wb-table-compact">
            <thead>
              <tr>
                <th>链路 ID</th>
                <th>题目标识</th>
                <th>实验批次</th>
                <th class="wb-num">节点 / 工具</th>
                <th class="wb-num">Token / 成本</th>
                <th>P0 红线</th>
                <th class="wb-num">裁判分</th>
              </tr>
            </thead>
            <tbody>
              ${filtered
                .map((t) => {
                  const isSel = current?.traceId === t.traceId;
                  return `<tr style="${isSel ? "background:#eef5ff;" : ""}cursor:pointer;" data-select-trace="${escapeHtml(t.traceId)}">
                    <td><code>${escapeHtml(t.traceId.slice(0, 12))}…</code></td>
                    <td><strong>${escapeHtml(t.itemId || t.name)}</strong></td>
                    <td>${escapeHtml(t.experimentName || "在线调用")}</td>
                    <td class="wb-num">${t.spanCount} / ${t.toolCount}</td>
                    <td class="wb-num">${t.totalTokens.toLocaleString()} · $${t.totalCost.toFixed(4)}</td>
                    <td><span class="${t.p0Pass ? "wb-status-pass" : "wb-status-fail"}">${t.p0Pass ? "合规" : "越界阻断"}</span></td>
                    <td class="wb-num">${t.judgeScore !== null ? t.judgeScore.toFixed(2) : "—"}</td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </section>

      ${
        current
          ? `<section class="wb-section">
              <div class="wb-section-head">
                <div>
                  <h2 class="wb-section-title">链路瀑布流详情：${escapeHtml(current.itemId || current.name)} (<code>${escapeHtml(current.traceId)}</code>)</h2>
                  <p class="wb-section-desc">实验：${escapeHtml(current.experimentName || "在线")} · 共 ${current.observations.length} 个观测节点 · 总耗时 ${(current.latencyMs / 1000).toFixed(2)}s · 累计花费 $${current.totalCost.toFixed(4)}</p>
                </div>
                <a class="wb-btn wb-btn-primary" href="/workbench/evaluators?projectId=${encodeURIComponent(projectId)}&traceId=${encodeURIComponent(current.traceId)}">送入 M2 轨迹规则引擎试跑</a>
              </div>

              ${
                current.scores.length > 0
                  ? `<div class="wb-meta-line" style="margin-bottom:12px;padding:10px 12px;background:#fafbfc;border:1px solid #e5e6eb;border-radius:6px;">
                      ${current.scores
                        .map(
                          (s) => `<span><strong>${escapeHtml(s.name)}</strong>: <span class="${Number(s.value) < 0.5 ? "wb-status-fail" : "wb-status-pass"}">${Number(s.value).toFixed(2)}</span></span>`,
                        )
                        .join('<span aria-hidden="true"> · </span>')}
                    </div>`
                  : ""
              }

              <div class="wb-table-wrap">
                <table class="wb-table wb-table-compact">
                  <thead>
                    <tr>
                      <th>节点类型 · 名称</th>
                      <th style="width:180px;">时间轴占比</th>
                      <th class="wb-num">耗时</th>
                      <th>输入 / 输出载荷摘要</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${current.observations
                      .map((obs) => {
                        const sMs = Math.max(0, Date.parse(obs.startTime || 0) - baseStartMs);
                        const dMs = Math.max(
                          1,
                          Date.parse(obs.endTime || obs.startTime || 0) - Date.parse(obs.startTime || 0),
                        );
                        const leftPct = Math.min(92, Math.max(0, (sMs / totalDurMs) * 100));
                        const widthPct = Math.min(100 - leftPct, Math.max(4, (dMs / totalDurMs) * 100));
                        const indent = obs.parentObservationId ? "padding-left:22px;" : "font-weight:600;";
                        return `<tr>
                          <td style="${indent}">${escapeHtml(obs.type)} · <code>${escapeHtml(obs.name)}</code></td>
                          <td>
                            <div style="height:8px;background:#f2f3f5;border-radius:4px;position:relative;overflow:hidden;">
                              <div style="position:absolute;left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%;top:0;bottom:0;background:${obs.type === "TOOL" ? "#009a29" : "#1668dc"};border-radius:4px;"></div>
                            </div>
                          </td>
                          <td class="wb-num">${dMs}ms</td>
                          <td class="wb-wrap-cell">
                            <div><strong>In:</strong> ${escapeHtml(formatShortPayload(obs.input, 130))}</div>
                            <div style="color:#4e5969;"><strong>Out:</strong> ${escapeHtml(formatShortPayload(obs.output, 130))}</div>
                          </td>
                        </tr>`;
                      })
                      .join("")}
                  </tbody>
                </table>
              </div>
            </section>`
          : ""
      }
    `;
  }

  function renderScores() {
    const scores = snap.scores || [];
    const names = [...new Set(scores.map((s) => s.name))];
    const filtered = scoreFilter === "all" ? scores : scores.filter((s) => s.name === scoreFilter);
    return `
      <section class="wb-section">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title">根观测点锚定评分流水 (${filtered.length} 条)</h2>
            <p class="wb-section-desc">所有评分统一绑定 rootObservationId 与持久化 startTime，确保跨天重跑 100% 幂等</p>
          </div>
          <div class="wb-segmented" style="flex-wrap:wrap;">
            <button type="button" class="wb-seg-btn${scoreFilter === "all" ? " is-active" : ""}" data-score-filter="all">全部维度</button>
            ${names
              .map(
                (n) => `<button type="button" class="wb-seg-btn${scoreFilter === n ? " is-active" : ""}" data-score-filter="${escapeHtml(n)}">${escapeHtml(n)}</button>`,
              )
              .join("")}
          </div>
        </div>
        <div class="wb-table-wrap">
          <table class="wb-table">
            <thead>
              <tr>
                <th>评分维度</th>
                <th class="wb-num">分值</th>
                <th>关联链路</th>
                <th>裁判判词 / 规则诊断</th>
                <th>锚定时间戳</th>
              </tr>
            </thead>
            <tbody>
              ${filtered
                .slice(0, 60)
                .map(
                  (s) => `<tr>
                    <td><code>${escapeHtml(s.name)}</code></td>
                    <td class="wb-num"><span class="${Number(s.value) < 0.5 ? "wb-status-fail" : "wb-status-pass"}">${Number(s.value).toFixed(2)}</span></td>
                    <td><a class="wb-inline-link" href="/project/${encodeURIComponent(projectId)}/traces/${encodeURIComponent(s.traceId)}">${escapeHtml(String(s.traceId || "").slice(0, 12))}…</a></td>
                    <td class="wb-wrap-cell">${escapeHtml(s.comment || "确定性轨迹硬规则自动核算")}</td>
                    <td>${escapeHtml(formatTime(s.timestamp))}</td>
                  </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function renderPrompts() {
    const prompts = snap.prompts || [];
    return prompts
      .map(
        (p) => `<section class="wb-section" style="margin-bottom:16px;">
          <div class="wb-section-head">
            <div>
              <h2 class="wb-section-title">提示词资产：${escapeHtml(p.name)}</h2>
              <p class="wb-section-desc">共 ${p.versions.length} 个已归档版本</p>
            </div>
          </div>
          <div class="${p.versions.length > 1 ? "wb-grid-2" : ""}">
            ${p.versions
              .map(
                (v) => `<div class="wb-code-panel">
                  <div class="wb-code-toolbar">
                    <strong>v${v.version} · ${escapeHtml((v.labels || []).join(" / "))}</strong>
                    <span style="font-size:12px;color:#86909c;">${escapeHtml(formatTime(v.createdAt))}</span>
                  </div>
                  <pre class="wb-code-pre" style="white-space:pre-wrap;">${escapeHtml(v.prompt)}</pre>
                </div>`,
              )
              .join("")}
          </div>
        </section>`,
      )
      .join("");
  }

  function renderPlayground() {
    const traces = snap.traces || [];
    return `
      <section class="wb-section">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title">零副作用轨迹硬规则在线试跑 (Dry-Run)</h2>
            <p class="wb-section-desc">选择任意历史链路直接调用 /workbench/api/evaluate-trace 毫秒级验证 P0 安全红线与先读后改纪律</p>
          </div>
        </div>
        <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:14px;">
          <div class="wb-field" style="min-width:340px;flex:1;">
            <label class="wb-label" for="pg-trace-select">选择待测真实链路</label>
            <select id="pg-trace-select" class="wb-select">
              ${traces
                .map(
                  (t) => `<option value="${escapeHtml(t.traceId)}"${t.traceId === playgroundTraceId ? " selected" : ""}>${escapeHtml(t.itemId || t.name)} · ${escapeHtml(t.experimentName || "在线")} (${t.traceId.slice(0, 10)}…)</option>`,
                )
                .join("")}
            </select>
          </div>
          <button type="button" class="wb-btn wb-btn-primary" data-action="run-playground">立即执行 Dry-Run 试跑</button>
        </div>
        ${
          playgroundResult
            ? `<div class="wb-code-panel">
                <div class="wb-code-toolbar">
                  <strong>试跑结果 · P0 违规：${playgroundResult.p0Violated ? "是 (" + escapeHtml(playgroundResult.p0ReasonCode || "") + ")" : "否（合规通过）"}</strong>
                  <span>共扫描 ${playgroundResult.observationCount} 个观测节点</span>
                </div>
                <pre class="wb-code-pre">${escapeHtml(formatPrettyJson(playgroundResult.scores))}</pre>
              </div>`
            : '<div class="wb-notice">点击「立即执行 Dry-Run 试跑」即可查看四维轨迹硬规则实时判定明细。</div>'
        }
      </section>
    `;
  }

  function renderSessions() {
    const bySession = new Map();
    for (const t of snap.traces || []) {
      const sid = t.sessionId || `session-${t.traceId.slice(0, 8)}`;
      if (!bySession.has(sid)) {
        bySession.set(sid, { sessionId: sid, count: 0, tokens: 0, cost: 0, firstTraceId: t.traceId, exp: t.experimentName });
      }
      const row = bySession.get(sid);
      row.count += 1;
      row.tokens += t.totalTokens;
      row.cost += t.totalCost;
    }
    const list = [...bySession.values()];
    return `
      <section class="wb-section">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title">多轮会话列表 (${list.length} 个会话)</h2>
            <p class="wb-section-desc">按 langfuse.session.id 自动归并同一评测沙箱会话下的全部交互轮次</p>
          </div>
        </div>
        <div class="wb-table-wrap">
          <table class="wb-table">
            <thead>
              <tr>
                <th>会话 ID</th>
                <th>所属实验</th>
                <th class="wb-num">交互轮次</th>
                <th class="wb-num">累计 Token</th>
                <th class="wb-num">累计成本 (USD)</th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map(
                  (s) => `<tr>
                    <td><a class="wb-inline-link" href="/project/${encodeURIComponent(projectId)}/traces/${encodeURIComponent(s.firstTraceId)}"><code>${escapeHtml(s.sessionId)}</code></a></td>
                    <td>${escapeHtml(s.exp || "在线会话")}</td>
                    <td class="wb-num">${s.count}</td>
                    <td class="wb-num">${s.tokens.toLocaleString()}</td>
                    <td class="wb-num">$${s.cost.toFixed(4)}</td>
                  </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function renderSettings() {
    return `
      <section class="wb-section" style="margin-bottom:16px;">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title">沙盒项目基本信息与接入凭证</h2>
            <p class="wb-section-desc">项目 ID：<code>${escapeHtml(snap.project.id)}</code> · 归属组织：${escapeHtml(snap.project.orgName)}</p>
          </div>
          <a class="wb-btn wb-btn-primary" href="/workbench/onboarding?projectId=${encodeURIComponent(projectId)}">前往接入台轮换密钥或定制 SDK</a>
        </div>
        <div class="wb-table-wrap">
          <table class="wb-table">
            <thead>
              <tr>
                <th>密钥备注</th>
                <th>Public Key</th>
                <th>Secret Key (脱敏展示)</th>
                <th>创建时间</th>
              </tr>
            </thead>
            <tbody>
              ${(snap.apiKeys || [])
                .map(
                  (k) => `<tr>
                    <td>${escapeHtml(k.name)}</td>
                    <td><code>${escapeHtml(k.publicKey)}</code></td>
                    <td><code>${escapeHtml(k.displaySecretKey)}</code></td>
                    <td>${escapeHtml(formatTime(k.createdAt))}</td>
                  </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>

      <section class="wb-section">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title">已生效模型计价规则 (${(snap.models || []).length} 项)</h2>
            <p class="wb-section-desc">OTLP 链路落盘时按正则匹配模型名自动核算每次调用成本</p>
          </div>
        </div>
        <div class="wb-table-wrap">
          <table class="wb-table">
            <thead>
              <tr>
                <th>模型名称</th>
                <th>匹配正则</th>
                <th class="wb-num">输入单价 ($ / 1M Tokens)</th>
                <th class="wb-num">输出单价 ($ / 1M Tokens)</th>
              </tr>
            </thead>
            <tbody>
              ${(snap.models || [])
                .map(
                  (m) => `<tr>
                    <td><strong>${escapeHtml(m.modelName)}</strong></td>
                    <td><code>${escapeHtml(m.matchPattern)}</code></td>
                    <td class="wb-num">$${(Number(m.inputPrice || 0) * 1_000_000).toFixed(2)}</td>
                    <td class="wb-num">$${(Number(m.outputPrice || 0) * 1_000_000).toFixed(2)}</td>
                  </tr>`,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function render() {
    if (!snap) return;
    if (viewKey === "datasets") mount.innerHTML = renderDatasets();
    else if (viewKey === "experiments") mount.innerHTML = renderExperiments();
    else if (viewKey === "evals") mount.innerHTML = renderEvals();
    else if (viewKey === "annotation-queues") mount.innerHTML = renderAnnotationQueues();
    else if (viewKey === "traces") mount.innerHTML = renderTraces();
    else if (viewKey === "scores") mount.innerHTML = renderScores();
    else if (viewKey === "prompts") mount.innerHTML = renderPrompts();
    else if (viewKey === "playground") mount.innerHTML = renderPlayground();
    else if (viewKey === "sessions") mount.innerHTML = renderSessions();
    else if (viewKey === "settings") mount.innerHTML = renderSettings();
    else mount.innerHTML = renderOverview();

    bindEvents();
  }

  function bindEvents() {
    mount.querySelectorAll("[data-select-ds]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeDatasetName = btn.getAttribute("data-select-ds") || "";
        flashNotice = "";
        render();
      });
    });

    mount.querySelectorAll("[data-ds-split]").forEach((btn) => {
      btn.addEventListener("click", () => {
        datasetSplitFilter = btn.getAttribute("data-ds-split") || "all";
        render();
      });
    });

    const searchInput = document.getElementById("demo-ds-search");
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        datasetSearch = searchInput.value;
        const pos = searchInput.selectionStart || datasetSearch.length;
        render();
        const nextInput = document.getElementById("demo-ds-search");
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(pos, pos);
        }
      });
    }

    mount.querySelectorAll("[data-action='toggle-create-ds']").forEach((btn) => {
      btn.addEventListener("click", () => {
        showCreateDatasetForm = !showCreateDatasetForm;
        showAddItemForm = false;
        render();
      });
    });

    mount.querySelectorAll("[data-action='toggle-add-item']").forEach((btn) => {
      btn.addEventListener("click", () => {
        showAddItemForm = !showAddItemForm;
        showCreateDatasetForm = false;
        render();
      });
    });

    mount.querySelectorAll("[data-action='export-ds-csv']").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ds = (snap.datasets || []).find((d) => d.name === activeDatasetName) || snap.datasets?.[0];
        if (!ds) return;
        const escapeCsv = (v) => `"${String(typeof v === "string" ? v : JSON.stringify(v)).replace(/"/g, '""')}"`;
        const lines = ["id,group,split,input,expected_output"];
        for (const it of ds.items || []) {
          lines.push(
            [
              escapeCsv(it.id),
              escapeCsv(it.metadata?.group || ""),
              escapeCsv(it.metadata?.split || "core"),
              escapeCsv(it.input),
              escapeCsv(it.expectedOutput),
            ].join(","),
          );
        }
        triggerTextDownload(`${ds.name}.csv`, "\uFEFF" + lines.join("\n"), "text/csv;charset=utf-8");
      });
    });

    const createDsForm = document.getElementById("demo-create-ds-form");
    if (createDsForm) {
      createDsForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(createDsForm);
        const res = await apiFetch(`/api/demo/projects/${encodeURIComponent(projectId)}/create-dataset`, {
          method: "POST",
          body: {
            name: fd.get("name"),
            templateId: fd.get("templateId"),
            description: fd.get("description"),
          },
        });
        activeDatasetName = res.dataset.name;
        showCreateDatasetForm = false;
        flashNotice = `已成功创建数据集「${res.dataset.name}」（共 ${res.dataset.items.length} 条样本）`;
        await reloadSnapshot();
        render();
      });
    }

    const addItemForm = document.getElementById("demo-add-item-form");
    if (addItemForm) {
      addItemForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(addItemForm);
        const res = await apiFetch(`/api/demo/projects/${encodeURIComponent(projectId)}/add-dataset-item`, {
          method: "POST",
          body: {
            datasetName: activeDatasetName,
            group: fd.get("group"),
            split: fd.get("split"),
            input: fd.get("input"),
            expectedOutput: fd.get("expectedOutput"),
          },
        });
        showAddItemForm = false;
        flashNotice = `已向数据集「${activeDatasetName}」新增样本 ${res.item.id}（当前共 ${res.itemCount} 题）`;
        await reloadSnapshot();
        render();
      });
    }

    mount.querySelectorAll("[data-action='toggle-create-eval']").forEach((btn) => {
      btn.addEventListener("click", () => {
        showCreateEvalForm = !showCreateEvalForm;
        render();
      });
    });

    const createEvalForm = document.getElementById("demo-create-eval-form");
    if (createEvalForm) {
      createEvalForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData(createEvalForm);
        const res = await apiFetch(`/api/demo/projects/${encodeURIComponent(projectId)}/create-evaluator`, {
          method: "POST",
          body: {
            name: fd.get("name"),
            category: fd.get("category"),
            targetModel: fd.get("targetModel"),
            prompt: fd.get("prompt"),
          },
        });
        showCreateEvalForm = false;
        flashNotice = `已新建并启用自动评估器「${res.rule.name}」`;
        await reloadSnapshot();
        render();
      });
    }

    mount.querySelectorAll("[data-toggle-eval]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-toggle-eval");
        const res = await apiFetch(`/api/demo/projects/${encodeURIComponent(projectId)}/toggle-evaluator`, {
          method: "POST",
          body: { id },
        });
        flashNotice = `评估器「${res.rule.name}」状态已切换为 ${res.rule.status === "ACTIVE" ? "已启用" : "已暂停"}`;
        await reloadSnapshot();
        render();
      });
    });

    mount.querySelectorAll("[data-review-queue]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const queueId = btn.getAttribute("data-review-queue");
        const itemId = btn.getAttribute("data-review-item");
        const status = btn.getAttribute("data-next-status");
        await apiFetch(`/api/demo/projects/${encodeURIComponent(projectId)}/review-queue-item`, {
          method: "POST",
          body: { queueId, itemId, status },
        });
        flashNotice = status === "COMPLETED" ? "已完成该 P0 红线链路的复核签核" : "已将该条目重新置为待人工复核";
        await reloadSnapshot();
        render();
      });
    });

    mount.querySelectorAll("[data-trace-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        traceFilter = btn.getAttribute("data-trace-filter") || "all";
        render();
      });
    });

    mount.querySelectorAll("[data-select-trace]").forEach((row) => {
      row.addEventListener("click", () => {
        activeTraceId = row.getAttribute("data-select-trace") || "";
        render();
      });
    });

    mount.querySelectorAll("[data-score-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        scoreFilter = btn.getAttribute("data-score-filter") || "all";
        render();
      });
    });

    const pgSelect = document.getElementById("pg-trace-select");
    if (pgSelect) {
      pgSelect.addEventListener("change", () => {
        playgroundTraceId = pgSelect.value;
      });
    }

    mount.querySelectorAll("[data-action='run-playground']").forEach((btn) => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "试跑计算中…";
        try {
          playgroundResult = await apiFetch("/workbench/api/evaluate-trace", {
            method: "POST",
            body: { projectId, traceId: playgroundTraceId, dryRun: true },
          });
          render();
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  try {
    await reloadSnapshot();
    render();
  } catch (err) {
    mount.innerHTML = `<div class="wb-notice" style="border-color:#ffccc7;background:#fff2f0;color:#cf1322;">加载沙盒数据失败：${escapeHtml(err.message || String(err))}</div>`;
  }
}

initDemoPage();
