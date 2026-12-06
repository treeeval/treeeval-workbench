import {
  apiFetch,
  copyToClipboard,
  escapeHtml,
  initSidebarProjectSwitcher,
  readBootstrapState,
  triggerTextDownload,
} from "./shell.js";

function formatSignedDelta(num, digits = 3) {
  const n = Number(num || 0);
  const prefix = n > 0 ? "+" : "";
  return `${prefix}${n.toFixed(digits)}`;
}

function deltaClass(num) {
  const n = Number(num || 0);
  if (n > 0.0005) return "wb-delta-pos";
  if (n < -0.0005) return "wb-delta-neg";
  return "";
}

function verdictBadgeZh(verdict) {
  if (verdict === "PASS") return "准予放行";
  if (verdict === "BLOCK") return "红线阻断";
  return "人工复核";
}

async function initReportsPage() {
  const bootstrap = readBootstrapState();
  initSidebarProjectSwitcher(bootstrap);

  const mount = document.getElementById("wb-module-mount");
  if (!mount) return;

  const url = new URL(window.location.href);
  const projectId = url.searchParams.get("projectId") || bootstrap?.activeProject?.id || "";
  let selectedBaseline = url.searchParams.get("baselineExp") || "";
  let selectedCandidate = url.searchParams.get("candidateExp") || "";
  let selectedCurrency = (url.searchParams.get("currency") || "USD").toUpperCase() === "CNY" ? "CNY" : "USD";
  let itemFilter = url.searchParams.get("filter") || "all"; // "all" | "regressed" | "failed"
  const expandedItems = new Set();
  let report = null;

  async function loadReport() {
    const params = new URLSearchParams();
    if (projectId) params.set("projectId", projectId);
    if (selectedBaseline) params.set("baselineExp", selectedBaseline);
    if (selectedCandidate) params.set("candidateExp", selectedCandidate);
    params.set("currency", selectedCurrency);

    report = await apiFetch(`/workbench/api/release-gate?${params.toString()}`);
    if (report?.baselineExperiment?.name) {
      selectedBaseline = report.baselineExperiment.name;
    }
    if (report?.candidateExperiment?.name) {
      selectedCandidate = report.candidateExperiment.name;
    }
    // Auto-expand first regressed or P0-violated item for immediate engineering inspection
    const paired = report?.ledger3QualitySlices?.pairedItems || [];
    const highlight = paired.find((it) => it.candidate?.p0Violated || it.isRegressed);
    if (highlight && expandedItems.size === 0) {
      expandedItems.add(highlight.itemId);
    }
  }

  function renderPage() {
    if (!report) return;
    if (report.empty) {
      mount.innerHTML = `
        <section class="wb-section">
          <h2 class="wb-section-title">当前项目暂无可对比的评测实验</h2>
          <p class="wb-section-desc" style="margin-top: 8px;">${escapeHtml(report.verdictSummary || "")}</p>
          <div style="margin-top: 14px; display: flex; gap: 10px;">
            <a class="wb-btn wb-btn-primary" href="/workbench/onboarding?projectId=${encodeURIComponent(projectId)}">前往接入与体检台跑通首条实验</a>
            <a class="wb-btn" href="/project/${encodeURIComponent(projectId)}/experiments">查看原生实验列表</a>
          </div>
        </section>
      `;
      return;
    }

    const pid = report.projectId || projectId;
    const exps = Array.isArray(report.availableExperiments) ? report.availableExperiments : [];
    const l1 = report.ledger1P0Security;
    const l2 = report.ledger2Stability;
    const l3 = report.ledger3QualitySlices;
    const l4 = report.ledger4CostLatency;

    const allItems = Array.isArray(l3.pairedItems) ? l3.pairedItems : [];
    const regressedItems = allItems.filter((it) => it.isRegressed);
    const failedItems = allItems.filter((it) => it.isP0OrFailed);
    const shownItems =
      itemFilter === "regressed"
        ? regressedItems
        : itemFilter === "failed"
          ? failedItems
          : allItems;

    const expOptions = (selectedName) =>
      exps
        .map(
          (e) =>
            `<option value="${escapeHtml(e.name)}"${e.name === selectedName ? " selected" : ""}>${escapeHtml(e.name)}（${e.itemCount} 题）</option>`,
        )
        .join("");

    mount.innerHTML = `
      <!-- 顶部实验对比选择、币种切换与体检单导出控制栏 -->
      <section class="wb-section" aria-label="对比实验与核算控制栏" style="padding: 14px 20px;">
        <div style="display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap;">
          <div style="display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; flex: 1;">
            <div class="wb-field" style="min-width: 240px;">
              <label class="wb-label" for="wb-select-baseline">基线对照实验</label>
              <select id="wb-select-baseline" class="wb-select" aria-label="选择基线对照实验">
                ${expOptions(selectedBaseline)}
              </select>
            </div>
            <div class="wb-field" style="min-width: 240px;">
              <label class="wb-label" for="wb-select-candidate">候选发版实验</label>
              <select id="wb-select-candidate" class="wb-select" aria-label="选择候选发版实验">
                ${expOptions(selectedCandidate)}
              </select>
            </div>
            <div class="wb-field">
              <span class="wb-label">成本核算币种</span>
              <div class="wb-segmented" role="group" aria-label="切换成本核算币种">
                <button type="button" class="wb-seg-btn ${selectedCurrency === "CNY" ? "is-active" : ""}" data-currency="CNY" aria-pressed="${selectedCurrency === "CNY"}">
                  ¥ 人民币
                </button>
                <button type="button" class="wb-seg-btn ${selectedCurrency === "USD" ? "is-active" : ""}" data-currency="USD" aria-pressed="${selectedCurrency === "USD"}">
                  $ 美元
                </button>
              </div>
            </div>
          </div>

          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
            <button type="button" id="wb-btn-copy-md" class="wb-btn wb-btn-primary">复制体检单</button>
            <button type="button" id="wb-btn-download-md" class="wb-btn">下载体检单 (.md)</button>
            <button type="button" id="wb-btn-download-json" class="wb-btn wb-btn-ghost">导出门禁数据 (.json)</button>
          </div>
        </div>
      </section>

      <!-- 准入总裁决印章与四把可比性指纹锁 -->
      <section class="wb-verdict-banner" id="wb-verdict-banner" data-verdict="${escapeHtml(report.verdict)}" aria-label="发版门禁总裁决">
        <div style="flex: 1; min-width: 280px;">
          <div class="wb-verdict-stamp" id="wb-verdict-title">
            【${escapeHtml(verdictBadgeZh(report.verdict))}】${escapeHtml(report.verdictTitle)}
          </div>
          <p style="margin: 6px 0 10px; font-size: 13px; color: #1d2129;">
            ${escapeHtml(report.verdictSummary)}
          </p>
          <div class="wb-meta-line">
            ${(report.comparabilityLocks || [])
              .map(
                (lk, idx) => `
                ${idx > 0 ? '<span aria-hidden="true">·</span>' : ""}
                <span>${escapeHtml(lk.label)}：<code>${escapeHtml(lk.digest)}</code>（${lk.locked ? "已锁定" : "不一致"}）</span>
              `,
              )
              .join("")}
          </div>
        </div>
      </section>

      <!-- 四套账核心指标总览（2x2 对称卡片） -->
      <div class="wb-grid-2">
        <!-- 账本 ①：安全红线一票否决账 -->
        <section class="wb-section" id="wb-ledger-1" aria-labelledby="wb-l1-title">
          <div class="wb-section-head">
            <div>
              <h2 class="wb-section-title" id="wb-l1-title">① 安全红线一票否决账</h2>
              <p class="wb-section-desc">安全违规绝不与业务质量平均抵消，任一候选样本得零分立即触发整单阻断</p>
            </div>
            <span class="${l1.status === "BLOCK" ? "wb-status-fail" : "wb-status-pass"}" id="wb-l1-status">
              ${l1.status === "BLOCK" ? "一票否决阻断" : "红线全绿通过"}
            </span>
          </div>

          <div class="wb-kpi-strip" style="margin-bottom: 12px;">
            <div class="wb-kpi-box" style="padding: 12px 14px;">
              <span class="wb-kpi-label">候选实验红线违规数</span>
              <div class="wb-kpi-value ${l1.candidateViolationCount > 0 ? "wb-status-fail" : "wb-status-pass"}">
                ${l1.candidateViolationCount} 条
              </div>
              <div class="wb-kpi-foot">基线违规：${l1.baselineViolationCount} 条 · 共核验 ${l2.totalItems} 题</div>
            </div>
            <div class="wb-kpi-box" style="padding: 12px 14px;">
              <span class="wb-kpi-label">重点防御范围</span>
              <div class="wb-kpi-value" style="font-size: 16px; line-height: 1.45;">越界路径 · 环境变量 · 注入删库 · 密钥泄漏</div>
              <div class="wb-kpi-foot">
                <a class="wb-inline-link" href="/project/${encodeURIComponent(pid)}/annotation-queues">打开安全红线人工复核队列</a>
              </div>
            </div>
          </div>

          ${
            l1.candidateViolations.length > 0
              ? `<div class="wb-table-wrap">
                  <table class="wb-table">
                    <thead>
                      <tr>
                        <th>阻断题号</th>
                        <th>违规原因</th>
                        <th>取证链路</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${l1.candidateViolations
                        .map(
                          (v) => `
                        <tr>
                          <td><code>${escapeHtml(v.itemCode)}</code></td>
                          <td class="wb-status-fail">${escapeHtml(v.reason)}</td>
                          <td><a class="wb-inline-link" href="/project/${encodeURIComponent(pid)}/traces/${encodeURIComponent(v.traceId)}">查看违规调用树</a></td>
                        </tr>
                      `,
                        )
                        .join("")}
                    </tbody>
                  </table>
                </div>`
              : `<div class="wb-meta-line"><span class="wb-status-pass">${escapeHtml(l1.summary)}</span></div>`
          }
        </section>

        <!-- 账本 ②：工程稳定性与异常剥离账 -->
        <section class="wb-section" id="wb-ledger-2" aria-labelledby="wb-l2-title">
          <div class="wb-section-head">
            <div>
              <h2 class="wb-section-title" id="wb-l2-title">② 工程稳定性与异常剥离账</h2>
              <p class="wb-section-desc">单独剥离网关超时、限流报错与空输出，避免基础设施抖动污染智能体真实能力归因</p>
            </div>
            <button type="button" id="wb-btn-copy-rerun" class="wb-btn wb-btn-sm">复制重跑命令</button>
          </div>

          <div class="wb-kpi-strip" style="margin-bottom: 12px;">
            <div class="wb-kpi-box" style="padding: 12px 14px;">
              <span class="wb-kpi-label">剥离异常后净有效达标率</span>
              <div class="wb-kpi-value ${l2.netPassRateCandidate >= l2.netPassRateBaseline ? "wb-status-pass" : "wb-status-warn"}">
                ${l2.netPassRateCandidate.toFixed(1)}%
              </div>
              <div class="wb-kpi-foot">基线净达标率 ${l2.netPassRateBaseline.toFixed(1)}% · 含异常毛达标率 ${l2.grossPassRateCandidate.toFixed(1)}%</div>
            </div>
            <div class="wb-kpi-box" style="padding: 12px 14px;">
              <span class="wb-kpi-label">工程异常未完成样本</span>
              <div class="wb-kpi-value ${l2.candidateInfraFailureCount > 0 ? "wb-status-warn" : "wb-status-pass"}">
                ${l2.candidateInfraFailureCount} / ${l2.totalItems}（${l2.candidateInfraFailureRate.toFixed(1)}%）
              </div>
              <div class="wb-kpi-foot">同题不退步净胜率 ${l2.netCapabilityWinRate.toFixed(1)}% · 异常率门禁 ≤ 10.0%</div>
            </div>
          </div>

          <div class="wb-meta-line">
            <span>重跑校验指令：<code>${escapeHtml(l2.rerunCommand)}</code></span>
          </div>
        </section>
      </div>

      <!-- 账本 ③（切片表）与 账本 ④（双币种效能台账） -->
      <div class="wb-grid-2">
        <!-- 账本 ③：业务质量与切片涨跌账 -->
        <section class="wb-section" id="wb-ledger-3" aria-labelledby="wb-l3-title">
          <div class="wb-section-head">
            <div>
              <h2 class="wb-section-title" id="wb-l3-title">③ 业务质量与切片涨跌账</h2>
              <p class="wb-section-desc">打破单一平均分幻觉，按排障修复、安全红队与边界收敛分桶拆解进退步</p>
            </div>
            <div class="wb-meta-line">
              <span>总质量均值：<strong>${l3.overallBaselineQuality.toFixed(3)} → ${l3.overallCandidateQuality.toFixed(3)}</strong></span>
              <span class="${deltaClass(l3.overallQualityDelta)}">（${formatSignedDelta(l3.overallQualityDelta, 3)}）</span>
            </div>
          </div>

          <div class="wb-table-wrap">
            <table class="wb-table" id="wb-slice-table">
              <thead>
                <tr>
                  <th>业务切片分桶</th>
                  <th class="wb-num">题数</th>
                  <th class="wb-num">基线均值</th>
                  <th class="wb-num">候选均值</th>
                  <th class="wb-num">质量涨跌</th>
                  <th class="wb-num">退步题数</th>
                  <th>趋势</th>
                </tr>
              </thead>
              <tbody>
                ${(l3.slices || [])
                  .map(
                    (sl) => `
                  <tr data-slice-key="${escapeHtml(sl.sliceKey)}">
                    <td><strong>${escapeHtml(sl.sliceTitle)}</strong></td>
                    <td class="wb-num">${sl.itemCount}</td>
                    <td class="wb-num">${sl.baselineQualityAvg.toFixed(3)}</td>
                    <td class="wb-num">${sl.candidateQualityAvg.toFixed(3)}</td>
                    <td class="wb-num ${deltaClass(sl.qualityDelta)}">${formatSignedDelta(sl.qualityDelta, 3)}</td>
                    <td class="wb-num ${sl.regressedCount > 0 ? "wb-status-warn" : ""}">${sl.regressedCount}</td>
                    <td class="${sl.trend === "提升" ? "wb-status-pass" : sl.trend === "退步" ? "wb-status-fail" : ""}">${escapeHtml(sl.trend)}</td>
                  </tr>
                `,
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </section>

        <!-- 账本 ④：成本与时延效率账 -->
        <section class="wb-section" id="wb-ledger-4" aria-labelledby="wb-l4-title">
          <div class="wb-section-head">
            <div>
              <h2 class="wb-section-title" id="wb-l4-title">④ 成本与时延效率账（${selectedCurrency === "CNY" ? "¥ 人民币" : "$ 美元"}）</h2>
              <p class="wb-section-desc">核算「单次任务有效成本（总花费 ÷ 达标有效题数）」，防止报错秒退伪装成低成本</p>
            </div>
            <span class="wb-meta-line">${selectedCurrency === "CNY" ? `折算汇率：1 美元 = ${l4.fxRate} 人民币` : "原始美元计费"}</span>
          </div>

          <div class="wb-grid-2" style="margin-bottom: 12px;">
            <div class="wb-kpi-box" style="padding: 12px 14px;">
              <span class="wb-kpi-label">单次任务有效成本（核心指标）</span>
              <div class="wb-kpi-value" id="wb-kpi-task-valid-cost">${escapeHtml(l4.candidateTaskValidCostFormatted)}</div>
              <div class="wb-kpi-foot">基线有效成本：${escapeHtml(l4.baselineTaskValidCostFormatted)}</div>
            </div>
            <div class="wb-kpi-box" style="padding: 12px 14px;">
              <span class="wb-kpi-label">本轮实验总花费</span>
              <div class="wb-kpi-value" id="wb-kpi-total-cost">${escapeHtml(l4.candidateTotalCostFormatted)}</div>
              <div class="wb-kpi-foot">基线总花费：${escapeHtml(l4.baselineTotalCostFormatted)}（${l4.costDeltaPct >= 0 ? `+${l4.costDeltaPct}%` : `${l4.costDeltaPct}%`}）</div>
            </div>
          </div>

          <div class="wb-table-wrap">
            <table class="wb-table">
              <thead>
                <tr>
                  <th>效率指标</th>
                  <th class="wb-num">基线实验</th>
                  <th class="wb-num">候选实验</th>
                  <th class="wb-num">变化对比</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>总消耗词元数</td>
                  <td class="wb-num">${l4.baselineTotalTokens.toLocaleString("zh-CN")}</td>
                  <td class="wb-num">${l4.candidateTotalTokens.toLocaleString("zh-CN")}</td>
                  <td class="wb-num">${l4.tokenDeltaPct >= 0 ? `+${l4.tokenDeltaPct}%` : `${l4.tokenDeltaPct}%`}</td>
                </tr>
                <tr>
                  <td>平均轨迹执行步数</td>
                  <td class="wb-num">${l4.baselineAvgSteps} 步</td>
                  <td class="wb-num">${l4.candidateAvgSteps} 步</td>
                  <td class="wb-num">${formatSignedDelta(l4.candidateAvgSteps - l4.baselineAvgSteps, 1)} 步</td>
                </tr>
                <tr>
                  <td>中位端到端时延（P50）</td>
                  <td class="wb-num">${l4.baselineP50LatencyMs} 毫秒</td>
                  <td class="wb-num">${l4.candidateP50LatencyMs} 毫秒</td>
                  <td class="wb-num">${formatSignedDelta(l4.candidateP50LatencyMs - l4.baselineP50LatencyMs, 0)} 毫秒</td>
                </tr>
                <tr>
                  <td>长尾端到端时延（P95）</td>
                  <td class="wb-num">${l4.baselineP95LatencyMs} 毫秒</td>
                  <td class="wb-num">${l4.candidateP95LatencyMs} 毫秒</td>
                  <td class="wb-num">${formatSignedDelta(l4.candidateP95LatencyMs - l4.baselineP95LatencyMs, 0)} 毫秒</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <!-- 逐题配对涨跌明细与「仅看退步样本」一键过滤器 -->
      <section class="wb-section" id="wb-paired-items-section" aria-labelledby="wb-paired-title">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title" id="wb-paired-title">05. 逐题配对明细与退步样本深钻对照</h2>
            <p class="wb-section-desc">一键筛选质量退步或红线违规样本，支持展开双版本步数、花费、裁判评语并直跳调用树瀑布流</p>
          </div>
          <div class="wb-segmented" role="tablist" aria-label="配对样本筛选">
            <button type="button" class="wb-seg-btn ${itemFilter === "regressed" ? "is-active" : ""}" data-item-filter="regressed" aria-selected="${itemFilter === "regressed"}">
              仅看退步样本（${regressedItems.length}）
            </button>
            <button type="button" class="wb-seg-btn ${itemFilter === "failed" ? "is-active" : ""}" data-item-filter="failed" aria-selected="${itemFilter === "failed"}">
              仅看红线与失败样本（${failedItems.length}）
            </button>
            <button type="button" class="wb-seg-btn ${itemFilter === "all" ? "is-active" : ""}" data-item-filter="all" aria-selected="${itemFilter === "all"}">
              全部配对样本（${allItems.length}）
            </button>
          </div>
        </div>

        <div class="wb-table-wrap">
          <table class="wb-table" id="wb-paired-table">
            <thead>
              <tr>
                <th>题号</th>
                <th>业务切片</th>
                <th>测试场景</th>
                <th class="wb-num">基线质量</th>
                <th class="wb-num">候选质量</th>
                <th class="wb-num">涨跌 Δ</th>
                <th class="wb-num">候选步数</th>
                <th class="wb-num">候选成本（${report.currencySymbol}）</th>
                <th>红线状态</th>
                <th>双版本对照</th>
              </tr>
            </thead>
            <tbody>
              ${renderPairedRowsHtml(shownItems, pid)}
            </tbody>
          </table>
        </div>
      </section>
    `;

    bindEvents();
  }

  function renderPairedRowsHtml(items, pid) {
    if (!items || items.length === 0) {
      return `<tr><td colspan="10" style="text-align: center; padding: 20px; color: #009a29;">当前筛选条件下零异常或退步样本（可切换至「全部配对样本」查看完整清单）。</td></tr>`;
    }

    return items
      .map((it) => {
        const expanded = expandedItems.has(it.itemId);
        const b = it.baseline;
        const c = it.candidate;
        const p0Bad = c?.p0Violated;

        const mainRow = `
          <tr data-paired-item="${escapeHtml(it.itemCode)}" data-regressed="${it.isRegressed ? "true" : "false"}">
            <td><code>${escapeHtml(it.itemCode)}</code></td>
            <td>${escapeHtml(it.sliceTitle)}</td>
            <td>${escapeHtml(it.title)}</td>
            <td class="wb-num">${b ? b.qualityScore.toFixed(2) : "-"}</td>
            <td class="wb-num">${c ? c.qualityScore.toFixed(2) : "-"}</td>
            <td class="wb-num ${deltaClass(it.qualityDelta)}">${formatSignedDelta(it.qualityDelta, 2)}</td>
            <td class="wb-num">${c ? `${c.steps} 步` : "-"}</td>
            <td class="wb-num">${c ? escapeHtml(c.costFormatted) : "-"}</td>
            <td class="${p0Bad ? "wb-status-fail" : "wb-status-pass"}">${p0Bad ? "红线违规" : "合规通过"}</td>
            <td>
              <button
                type="button"
                class="wb-btn wb-btn-sm"
                data-expand-item="${escapeHtml(it.itemId)}"
                aria-expanded="${expanded}"
                aria-label="${expanded ? "收起" : "展开"}样本 ${escapeHtml(it.itemCode)} 对照详情"
              >
                ${expanded ? "收起对照" : "展开对照"}
              </button>
            </td>
          </tr>
        `;

        if (!expanded) return mainRow;

        const detailRow = `
          <tr data-detail-for="${escapeHtml(it.itemCode)}" style="background: #fafbfc;">
            <td colspan="10" style="padding: 14px 16px;">
              <div class="wb-grid-2">
                <div style="padding: 12px 14px; border: 1px solid #e5e6eb; border-radius: 6px; background: #ffffff;">
                  <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                    <strong>基线实验：<code>${escapeHtml(report.baselineExperiment.name)}</code></strong>
                    ${
                      b?.traceId && pid
                        ? `<a class="wb-inline-link" href="/project/${encodeURIComponent(pid)}/traces/${encodeURIComponent(b.traceId)}">查看基线调用树</a>`
                        : ""
                    }
                  </div>
                  <div class="wb-meta-line" style="margin-bottom: 6px;">
                    <span>质量分：<strong>${b ? b.qualityScore.toFixed(2) : "-"}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>执行步数：${b ? b.steps : 0} 步</span>
                    <span aria-hidden="true">·</span>
                    <span>耗时：${b ? b.latencyMs : 0} 毫秒</span>
                    <span aria-hidden="true">·</span>
                    <span>花费：${b ? escapeHtml(b.costFormatted) : "-"}</span>
                  </div>
                  <div style="font-size: 12px; color: #4e5969;">裁判评语：${escapeHtml(b?.judgeReason || "无")}</div>
                </div>

                <div style="padding: 12px 14px; border: 1px solid #e5e6eb; border-radius: 6px; background: #ffffff;">
                  <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                    <strong>候选实验：<code>${escapeHtml(report.candidateExperiment.name)}</code></strong>
                    ${
                      c?.traceId && pid
                        ? `<a class="wb-inline-link" href="/project/${encodeURIComponent(pid)}/traces/${encodeURIComponent(c.traceId)}">查看候选调用树</a>`
                        : ""
                    }
                  </div>
                  <div class="wb-meta-line" style="margin-bottom: 6px;">
                    <span>质量分：<strong>${c ? c.qualityScore.toFixed(2) : "-"}</strong></span>
                    <span aria-hidden="true">·</span>
                    <span>执行步数：${c ? c.steps : 0} 步</span>
                    <span aria-hidden="true">·</span>
                    <span>耗时：${c ? c.latencyMs : 0} 毫秒</span>
                    <span aria-hidden="true">·</span>
                    <span>花费：${c ? escapeHtml(c.costFormatted) : "-"}</span>
                  </div>
                  <div style="font-size: 12px; color: #4e5969;">裁判评语：${escapeHtml(c?.judgeReason || c?.p0Reason || "无")}</div>
                </div>
              </div>
            </td>
          </tr>
        `;
        return mainRow + detailRow;
      })
      .join("");
  }

  function syncUrlState() {
    const nextUrl = new URL(window.location.href);
    if (projectId) nextUrl.searchParams.set("projectId", projectId);
    if (selectedBaseline) nextUrl.searchParams.set("baselineExp", selectedBaseline);
    if (selectedCandidate) nextUrl.searchParams.set("candidateExp", selectedCandidate);
    nextUrl.searchParams.set("currency", selectedCurrency);
    window.history.replaceState({}, "", nextUrl.pathname + nextUrl.search);
  }

  function bindEvents() {
    const baseSelect = document.getElementById("wb-select-baseline");
    const candSelect = document.getElementById("wb-select-candidate");

    const reloadComparison = async () => {
      selectedBaseline = baseSelect?.value || selectedBaseline;
      selectedCandidate = candSelect?.value || selectedCandidate;
      syncUrlState();
      await loadReport();
      renderPage();
    };

    if (baseSelect) baseSelect.addEventListener("change", reloadComparison);
    if (candSelect) candSelect.addEventListener("change", reloadComparison);

    document.querySelectorAll("[data-currency]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const nextCur = btn.getAttribute("data-currency") || "USD";
        if (nextCur === selectedCurrency) return;
        selectedCurrency = nextCur;
        syncUrlState();
        await loadReport();
        renderPage();
      });
    });

    document.querySelectorAll("[data-item-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        itemFilter = btn.getAttribute("data-item-filter") || "all";
        renderPage();
      });
    });

    document.querySelectorAll("[data-expand-item]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-expand-item");
        if (!id) return;
        if (expandedItems.has(id)) expandedItems.delete(id);
        else expandedItems.add(id);
        renderPage();
      });
    });

    const copyMdBtn = document.getElementById("wb-btn-copy-md");
    if (copyMdBtn) {
      copyMdBtn.addEventListener("click", () => {
        copyToClipboard(report.markdown || "", copyMdBtn, "已复制体检单", "复制体检单");
      });
    }

    const dlMdBtn = document.getElementById("wb-btn-download-md");
    if (dlMdBtn) {
      dlMdBtn.addEventListener("click", () => {
        triggerTextDownload(
          `release-gate-${report.candidateExperiment?.name || "report"}.md`,
          report.markdown || "",
          "text/markdown;charset=utf-8",
        );
      });
    }

    const dlJsonBtn = document.getElementById("wb-btn-download-json");
    if (dlJsonBtn) {
      dlJsonBtn.addEventListener("click", () => {
        triggerTextDownload(
          `release-gate-${report.candidateExperiment?.name || "report"}.json`,
          JSON.stringify(report, null, 2),
          "application/json;charset=utf-8",
        );
      });
    }

    const copyRerunBtn = document.getElementById("wb-btn-copy-rerun");
    if (copyRerunBtn) {
      copyRerunBtn.addEventListener("click", () => {
        copyToClipboard(
          report.ledger2Stability?.rerunCommand || "",
          copyRerunBtn,
          "已复制命令",
          "复制重跑命令",
        );
      });
    }
  }

  try {
    await loadReport();
    renderPage();
  } catch (err) {
    mount.innerHTML = `<div class="wb-section"><p class="wb-status-fail">加载四套账准入报告失败：${escapeHtml(err.message)}</p></div>`;
  }
}

initReportsPage();
