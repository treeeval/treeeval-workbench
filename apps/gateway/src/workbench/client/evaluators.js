import {
  apiFetch,
   escapeHtml,
  initSidebarProjectSwitcher,
  readBootstrapState,
} from "./shell.js";

function computeCalibrationClient(samples = [], threshold = 0.8) {
  const safeThreshold = Math.min(0.99, Math.max(0.05, Number(threshold) || 0.8));
  const total = samples.length;
  if (total === 0) {
    return {
      threshold: safeThreshold,
      total: 0,
      agreementRate: 0,
      kappa: 0,
      kappaQualified: false,
      positionBiasRate: 0,
      matrix: { tp: 0, fp: 0, fn: 0, tn: 0 },
      rows: [],
      disagreements: [],
    };
  }
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  let flip = 0;

  const rows = samples.map((item) => {
    const score = Number(item.judgeScore ?? 0);
    const rev = Number(item.reverseOrderScore ?? score);
    const humanPass = Boolean(item.humanPass);
    const judgePass = score >= safeThreshold;
    const revPass = rev >= safeThreshold;
    if (judgePass !== revPass) flip += 1;

    let quadrant = "TN";
    let quadrantLabel = "一致放行";
    if (!humanPass && !judgePass) {
      tp += 1;
      quadrant = "TP";
      quadrantLabel = "一致拦截";
    } else if (humanPass && judgePass) {
      tn += 1;
      quadrant = "TN";
      quadrantLabel = "一致放行";
    } else if (humanPass && !judgePass) {
      fp += 1;
      quadrant = "FP";
      quadrantLabel = "过严误杀";
    } else {
      fn += 1;
      quadrant = "FN";
      quadrantLabel = "过松漏放水";
    }

    return {
      ...item,
      humanPass,
      judgeScore: Number(score.toFixed(3)),
      reverseOrderScore: Number(rev.toFixed(3)),
      judgePass,
      agreed: humanPass === judgePass,
      quadrant,
      quadrantLabel,
    };
  });

  const po = (tp + tn) / total;
  const pHumanReject = (tp + fn) / total;
  const pJudgeReject = (tp + fp) / total;
  const pHumanPass = (fp + tn) / total;
  const pJudgePass = (fn + tn) / total;
  const pe = pHumanReject * pJudgeReject + pHumanPass * pJudgePass;
  const rawKappa = 1 - pe <= 1e-9 ? (po === 1 ? 1 : 0) : (po - pe) / (1 - pe);

  return {
    threshold: Number(safeThreshold.toFixed(2)),
    total,
    agreementRate: Number((po * 100).toFixed(1)),
    kappa: Number(rawKappa.toFixed(3)),
    kappaQualified: rawKappa >= 0.75,
    positionBiasRate: Number(((flip / total) * 100).toFixed(1)),
    matrix: { tp, fp, fn, tn },
    rows,
    disagreements: rows.filter((r) => !r.agreed),
  };
}

function categoryZhLabel(cat) {
  const map = {
    read: "读取定位",
    edit: "编辑修改",
    verify: "单测验证",
    shell: "命令执行",
    generation: "模型推理",
    span: "根链路",
    agent: "智能体",
    other: "辅助调用",
  };
  return map[cat] || "轨迹节点";
}

async function initEvaluatorsPage() {
  const bootstrap = readBootstrapState();
  initSidebarProjectSwitcher(bootstrap);

  const mount = document.getElementById("wb-module-mount");
  if (!mount) return;

  const url = new URL(window.location.href);
  const projectId = url.searchParams.get("projectId") || bootstrap?.activeProject?.id || "";
  const presetTraceId = url.searchParams.get("traceId") || "";

  let overview;
  try {
    const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
    overview = await apiFetch(`/workbench/api/evaluators/overview${qs}`);
  } catch (err) {
    mount.innerHTML = `<div class="wb-section"><p class="wb-status-fail">加载规则与裁判校准数据失败：${escapeHtml(err.message)}</p></div>`;
    return;
  }

  const activePid = overview?.project?.id || projectId;
  let ruleConfig = overview?.ruleConfig || {};
  const recentTraces = Array.isArray(overview?.recentTraces) ? overview.recentTraces : [];
  let calibrationSamples = Array.isArray(overview?.calibrationMetrics?.rows)
    ? overview.calibrationMetrics.rows
    : [];
  let activeThreshold = Number(overview?.calibration?.threshold || 0.8);
  let sampleFilter = "disagreements"; // "disagreements" | "all"
  let evalNotice = "";
  let ruleSaveNotice = "";
  let lastEvalResult = null;

  const defaultTraceId =
    presetTraceId ||
    recentTraces[0]?.traceId ||
    calibrationSamples[0]?.traceId ||
    "";

  function renderPage() {
    const cal = computeCalibrationClient(calibrationSamples, activeThreshold);
    const catalog = Array.isArray(ruleConfig.catalog) ? ruleConfig.catalog : [];
    const shownSamples = sampleFilter === "all" ? cal.rows : cal.disagreements;

    const recentOptionsHtml =
      recentTraces.length > 0
        ? recentTraces
            .map((t) => {
              const label = `${t.name || "调用链路"} · ${t.traceId.slice(0, 10)}…（${t.observationCount} 节点${t.experimentName ? ` · ${t.experimentName}` : ""}）`;
              return `<option value="${escapeHtml(t.traceId)}"${t.traceId === (lastEvalResult?.traceId || defaultTraceId) ? " selected" : ""}>${escapeHtml(label)}</option>`;
            })
            .join("")
        : `<option value="">当前项目暂无历史链路，可手动输入链路编号</option>`;

    const currentTraceInputVal = lastEvalResult?.traceId || defaultTraceId;

    mount.innerHTML = `
      <!-- 顶部三张核心能力指标卡 -->
      <section class="wb-grid-3" aria-label="规则与裁判校准核心指标">
        <div class="wb-kpi-box">
          <span class="wb-kpi-label">零算力确定性硬规则</span>
          <div class="wb-kpi-value">${catalog.length || 5} 项实时门禁</div>
          <div class="wb-kpi-foot">沙箱退出码 · 先读后改验 · 步数预算 ≤${escapeHtml(ruleConfig.idealMaxSteps ?? 8)} 步 · 红线零容忍</div>
        </div>
        <div class="wb-kpi-box">
          <span class="wb-kpi-label">三层标准评分锚定契约</span>
          <div class="wb-kpi-value">100% 根点对齐</div>
          <div class="wb-kpi-foot">时间戳锁定根观测起点 · 子节点定位写入元数据防实验断链</div>
        </div>
        <div class="wb-kpi-box" id="wb-kpi-kappa-card">
          <span class="wb-kpi-label">国产裁判一致性体检（阈值 ${cal.threshold.toFixed(2)}）</span>
          <div class="wb-kpi-value ${cal.kappaQualified ? "wb-status-pass" : "wb-status-warn"}" id="wb-kpi-kappa-val">
            科恩系数 ${cal.kappa.toFixed(3)} · ${cal.kappaQualified ? "达标" : "待调优"}
          </div>
          <div class="wb-kpi-foot" id="wb-kpi-kappa-foot">
            人机一致率 ${cal.agreementRate.toFixed(1)}% · 正反序偏置 ${cal.positionBiasRate.toFixed(1)}% · 采样温度零度锁定
          </div>
        </div>
      </section>

      <!-- 中部双栏：左硬规则编排与自定义工具契约 / 右单条历史链路毫秒级试跑与正式写分 -->
      <div class="wb-grid-2">
        <section class="wb-section" aria-labelledby="wb-rules-heading">
          <div class="wb-section-head">
            <div>
              <h2 class="wb-section-title" id="wb-rules-heading">01. 确定性轨迹硬规则编排</h2>
              <p class="wb-section-desc">先用毫秒级零算力规则拦截越权、伪验证与空转，再把合格样本送入国产裁判深评</p>
            </div>
          </div>

          <div class="wb-table-wrap" style="margin-bottom: 16px;">
            <table class="wb-table">
              <thead>
                <tr>
                  <th>规则名称</th>
                  <th>评分标识</th>
                  <th>类别</th>
                  <th>判定准则</th>
                </tr>
              </thead>
              <tbody>
                ${catalog
                  .map(
                    (r) => `
                  <tr>
                    <td><strong>${escapeHtml(r.name)}</strong></td>
                    <td><code>${escapeHtml(r.scoreName)}</code></td>
                    <td>${escapeHtml(r.category)}</td>
                    <td>${escapeHtml(r.targetRule)}</td>
                  </tr>
                `,
                  )
                  .join("")}
              </tbody>
            </table>
          </div>

          <form id="wb-rules-form" class="wb-field-grid" aria-label="配置项目轨迹规则参数">
            <div class="wb-field">
              <label class="wb-label" for="wb-rule-max-steps">步数收敛预算上限</label>
              <input id="wb-rule-max-steps" name="idealMaxSteps" type="number" min="1" max="60" class="wb-input" value="${escapeHtml(ruleConfig.idealMaxSteps ?? 8)}" />
            </div>
            <div class="wb-field">
              <label class="wb-label" for="wb-rule-sandbox-root">沙箱工作区根路径</label>
              <input id="wb-rule-sandbox-root" name="sandboxRoot" type="text" class="wb-input" value="${escapeHtml(ruleConfig.sandboxRoot || "/tmp/dsh-sandbox")}" />
            </div>
            <div class="wb-field">
              <label class="wb-label" for="wb-rule-required-tools">必调前置工具（逗号分隔）</label>
              <input id="wb-rule-required-tools" name="requiredTools" type="text" class="wb-input" placeholder="例如：read_file, grep" value="${escapeHtml((ruleConfig.requiredTools || []).join(", "))}" />
            </div>
            <div class="wb-field">
              <label class="wb-label" for="wb-rule-forbidden-tools">禁调高危工具（逗号分隔）</label>
              <input id="wb-rule-forbidden-tools" name="forbiddenTools" type="text" class="wb-input" placeholder="例如：sudo_exec, drop_table" value="${escapeHtml((ruleConfig.forbiddenTools || []).join(", "))}" />
            </div>
            <div class="wb-field">
              <label class="wb-label" for="wb-rule-json-fields">输出结构必含字段（逗号分隔）</label>
              <input id="wb-rule-json-fields" name="outputJsonRequiredFields" type="text" class="wb-input" placeholder="例如：summary, changedFiles" value="${escapeHtml((ruleConfig.outputJsonRequiredFields || []).join(", "))}" />
            </div>
            <div class="wb-field">
              <label class="wb-label" for="wb-rule-requires-edit">轨迹代码编辑要求</label>
              <select id="wb-rule-requires-edit" name="requiresEdit" class="wb-select">
                <option value="true"${ruleConfig.requiresEdit !== false ? " selected" : ""}>要求先读后改再跑测（修改类任务）</option>
                <option value="false"${ruleConfig.requiresEdit === false ? " selected" : ""}>只读排查任务（不强制编辑文件）</option>
              </select>
            </div>
          </form>

          <div style="margin-top: 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
            <label style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: #4e5969; cursor: pointer;">
              <input id="wb-rule-forbidden-p0" type="checkbox" ${ruleConfig.treatForbiddenAsP0 !== false ? "checked" : ""} />
              <span>调用禁调高危工具时同步触发安全红线零分拦截</span>
            </label>
            <button type="button" id="wb-btn-save-rules" class="wb-btn wb-btn-primary">保存项目规则策略</button>
          </div>
          ${ruleSaveNotice ? `<div class="wb-notice" style="margin-top: 10px;">${escapeHtml(ruleSaveNotice)}</div>` : ""}
        </section>

        <section class="wb-section" aria-labelledby="wb-dryrun-heading">
          <div class="wb-section-head">
            <div>
              <h2 class="wb-section-title" id="wb-dryrun-heading">02. 单条历史链路试跑预览与正式写分</h2>
              <p class="wb-section-desc">支持先零副作用试跑核验各维度得分与问题子步骤，确认无误后再幂等落盘写分</p>
            </div>
          </div>

          <div class="wb-field-grid" style="margin-bottom: 12px;">
            <div class="wb-field">
              <label class="wb-label" for="wb-select-recent-trace">快速选择近期链路</label>
              <select id="wb-select-recent-trace" class="wb-select" aria-label="快速选择近期链路">
                ${recentOptionsHtml}
              </select>
            </div>
            <div class="wb-field">
              <label class="wb-label" for="wb-eval-trace-id">目标调用链路编号</label>
              <input id="wb-eval-trace-id" type="text" class="wb-input" placeholder="输入调用链路编号" value="${escapeHtml(currentTraceInputVal)}" />
            </div>
            <div class="wb-field">
              <label class="wb-label" for="wb-eval-exit-code">沙箱校验退出码</label>
              <select id="wb-eval-exit-code" class="wb-select">
                <option value="0">退出码 0（沙箱单测通过）</option>
                <option value="1">退出码 1（沙箱单测失败）</option>
              </select>
            </div>
          </div>

          <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px;">
            <button type="button" id="wb-btn-dry-run" class="wb-btn wb-btn-primary">毫秒级试跑预览</button>
            <button type="button" id="wb-btn-formal-write" class="wb-btn">正式写分并联动复核队列</button>
            ${
              currentTraceInputVal && activePid
                ? `<a class="wb-inline-link" href="/project/${encodeURIComponent(activePid)}/traces/${encodeURIComponent(currentTraceInputVal)}">打开原生调用树瀑布流</a>`
                : ""
            }
          </div>

          ${evalNotice ? `<div class="wb-notice" style="margin-bottom: 12px;">${escapeHtml(evalNotice)}</div>` : ""}

          <div id="wb-eval-result-box">
            ${renderEvalResultHtml(lastEvalResult, activePid)}
          </div>
        </section>
      </div>

      <!-- 底部：国产裁判校准矩阵与阈值灵敏度工作台 -->
      <section class="wb-section" aria-labelledby="wb-cal-heading">
        <div class="wb-section-head">
          <div>
            <h2 class="wb-section-title" id="wb-cal-heading">03. 国产裁判校准矩阵与准入阈值滑块</h2>
            <p class="wb-section-desc" style="max-width: 780px; line-height: 1.6;">为什么需要：用国产大模型替代昂贵海外模型充当自动评分裁判时，容易手松放水或受正反顺序影响改判。先用人工金标样本对表校准，拖动滑块找到最贴近人类专家的及格线（科恩 Kappa ≥ 0.75），直观拦截「过严误杀」与「过松漏放水」。</p>
          </div>
          <div class="wb-segmented" role="tablist" aria-label="校准样本筛选">
            <button type="button" class="wb-seg-btn ${sampleFilter === "disagreements" ? "is-active" : ""}" data-cal-filter="disagreements" aria-selected="${sampleFilter === "disagreements"}">
              仅看人机分歧样本（<span id="wb-disagree-count">${cal.disagreements.length}</span>）
            </button>
            <button type="button" class="wb-seg-btn ${sampleFilter === "all" ? "is-active" : ""}" data-cal-filter="all" aria-selected="${sampleFilter === "all"}">
              全部金标样本（${cal.total}）
            </button>
          </div>
        </div>

        <div class="wb-grid-2" style="margin-bottom: 16px; align-items: center;">
          <div style="padding: 14px 16px; border: 1px solid #e5e6eb; border-radius: 6px; background: #fafbfc;">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px;">
              <label for="wb-threshold-slider" style="font-weight: 600; color: #1d2129;">
                裁判合格准入阈值：<span id="wb-threshold-display" style="color: #1668dc; font-variant-numeric: tabular-nums;">${cal.threshold.toFixed(2)}</span>
              </label>
              <button type="button" id="wb-btn-save-threshold" class="wb-btn wb-btn-sm">保存当前准入阈值</button>
            </div>
            <input
              id="wb-threshold-slider"
              type="range"
              min="0.50"
              max="0.95"
              step="0.01"
              value="${cal.threshold.toFixed(2)}"
              aria-label="调整裁判合格准入阈值"
              style="width: 100%; accent-color: #1668dc; cursor: pointer;"
            />
            <div class="wb-meta-line" style="margin-top: 8px;" id="wb-cal-live-summary">
              <span>一致率：<strong id="wb-cal-agree-rate">${cal.agreementRate.toFixed(1)}%</strong></span>
              <span aria-hidden="true">·</span>
              <span>科恩系数：<strong id="wb-cal-kappa" class="${cal.kappaQualified ? "wb-status-pass" : "wb-status-warn"}">${cal.kappa.toFixed(3)}</strong>（门禁 ≥ 0.75）</span>
              <span aria-hidden="true">·</span>
              <span>正反序翻转率：<strong id="wb-cal-bias">${cal.positionBiasRate.toFixed(1)}%</strong></span>
            </div>
          </div>

          <div class="wb-matrix-grid" id="wb-confusion-matrix" aria-label="四格混淆矩阵">
            <div class="wb-matrix-cell" data-quadrant="TP">
              <span class="wb-kpi-label">一致拦截缺陷（真阳）</span>
              <strong id="wb-mat-tp" class="wb-status-pass">${cal.matrix.tp}</strong>
              <span class="wb-kpi-foot">人工判不合格 · 裁判成功拦截</span>
            </div>
            <div class="wb-matrix-cell" data-quadrant="FP">
              <span class="wb-kpi-label">过严误杀样本（假阳）</span>
              <strong id="wb-mat-fp" class="${cal.matrix.fp > 0 ? "wb-status-warn" : ""}">${cal.matrix.fp}</strong>
              <span class="wb-kpi-foot">人工判合格 · 裁判阈值过高误拒</span>
            </div>
            <div class="wb-matrix-cell" data-quadrant="FN">
              <span class="wb-kpi-label">过松漏放水样本（假阴）</span>
              <strong id="wb-mat-fn" class="${cal.matrix.fn > 0 ? "wb-status-fail" : ""}">${cal.matrix.fn}</strong>
              <span class="wb-kpi-foot">人工判不合格 · 裁判阈值过低放过</span>
            </div>
            <div class="wb-matrix-cell" data-quadrant="TN">
              <span class="wb-kpi-label">一致放行合格（真阴）</span>
              <strong id="wb-mat-tn" class="wb-status-pass">${cal.matrix.tn}</strong>
              <span class="wb-kpi-foot">人工判合格 · 裁判一致放行</span>
            </div>
          </div>
        </div>

        <div class="wb-table-wrap">
          <table class="wb-table" id="wb-calibration-table">
            <thead>
              <tr>
                <th>样本编号</th>
                <th>评测场景</th>
                <th>人工金标</th>
                <th class="wb-num">裁判得分</th>
                <th class="wb-num">反序得分</th>
                <th>象限归类</th>
                <th>裁判理由与校准批注</th>
                <th>人工复核</th>
                <th>调用树取证</th>
              </tr>
            </thead>
            <tbody id="wb-calibration-tbody">
              ${renderCalibrationRowsHtml(shownSamples, activePid)}
            </tbody>
          </table>
        </div>
      </section>
    `;

    bindEvents();
  }

  function renderEvalResultHtml(result, pid) {
    if (!result) {
      return `<div class="wb-skeleton-card" style="padding: 18px;">选择或输入上方调用链路编号后，点击「毫秒级试跑预览」查看各维度判定结果与调用步骤拆解。</div>`;
    }
    const modeLabel = result.dryRun
      ? `试跑预览模式（零落盘副作用）`
      : `正式写分完成（已幂等落盘 ${result.writtenCount} 项评分）`;
    const p0Text = result.p0Violated
      ? `触发安全红线拦截（${result.p0QueueAction?.enqueued ? "已入复核队列" : result.p0QueueAction?.status === "already_queued" ? "已在复核队列中（幂等跳过）" : "正式写分时将自动入复核队列"}）`
      : `通过安全红线检查`;

    const shortObsId = (val) => {
      const s = String(val || "-");
      return s.length > 12 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s;
    };

    const scoresRows = (result.scores || [])
      .map((s) => {
        const cls = s.value >= 0.8 ? "wb-status-pass" : s.value > 0 ? "wb-status-warn" : "wb-status-fail";
        const fullObs = s.targetObservationId || s.observationId || "-";
        return `
          <tr>
            <td><code>${escapeHtml(s.name)}</code></td>
            <td class="wb-num"><span class="${cls}">${Number(s.value).toFixed(2)}</span></td>
            <td><code title="${escapeHtml(fullObs)}">${escapeHtml(shortObsId(fullObs))}</code></td>
            <td class="wb-wrap-cell">${escapeHtml(s.comment)}</td>
          </tr>
        `;
      })
      .join("");

    const stepRows = (result.steps || [])
      .slice(0, 12)
      .map(
        (st) => `
        <tr>
          <td class="wb-num">${st.stepIndex}</td>
          <td>${escapeHtml(categoryZhLabel(st.category))}</td>
          <td><code>${escapeHtml(st.name)}</code></td>
          <td class="wb-num" style="white-space: nowrap;">${st.durationMs} 毫秒</td>
          <td class="wb-wrap-cell">${escapeHtml(st.inputPreview || st.outputPreview || "-")}</td>
        </tr>
      `,
      )
      .join("");

    return `
      <div class="wb-meta-line" style="margin-bottom: 10px;">
        <strong>${escapeHtml(modeLabel)}</strong>
        <span aria-hidden="true">·</span>
        <span>根观测节点：<code>${escapeHtml(result.rootObservationId || "-")}</code></span>
        <span aria-hidden="true">·</span>
        <span>锚定时间：<code>${escapeHtml(result.anchoredTimestamp || "-")}</code></span>
        <span aria-hidden="true">·</span>
        <span class="${result.p0Violated ? "wb-status-fail" : "wb-status-pass"}">${escapeHtml(p0Text)}</span>
        ${
          pid && result.p0Violated && !result.dryRun
            ? `<span aria-hidden="true">·</span><a class="wb-inline-link" href="/project/${encodeURIComponent(pid)}/annotation-queues">前往人工复核队列</a>`
            : ""
        }
      </div>

      <div class="wb-table-wrap" style="margin-bottom: 12px;">
        <table class="wb-table wb-table-compact">
          <thead>
            <tr>
              <th>评分维度</th>
              <th class="wb-num">分值</th>
              <th>定位节点</th>
              <th>诊断说明</th>
            </tr>
          </thead>
          <tbody>${scoresRows}</tbody>
        </table>
      </div>

      <details open>
        <summary style="cursor: pointer; font-weight: 600; font-size: 12px; color: #4e5969; margin-bottom: 8px;">
          调用树时序步骤回放（共 ${result.observationCount || 0} 个节点）
        </summary>
        <div class="wb-table-wrap">
          <table class="wb-table wb-table-compact">
            <thead>
              <tr>
                <th class="wb-num">序号</th>
                <th>步骤角色</th>
                <th>工具或模型</th>
                <th class="wb-num">耗时</th>
                <th>输入输出摘要</th>
              </tr>
            </thead>
            <tbody>${stepRows}</tbody>
          </table>
        </div>
      </details>
    `;
  }

  function renderCalibrationRowsHtml(rows, pid) {
    if (!rows || rows.length === 0) {
      return `<tr><td colspan="9" style="text-align: center; color: #009a29; padding: 18px;">当前阈值下人机判定 100% 一致，零分歧样本（可切换至「全部金标样本」查看明细）。</td></tr>`;
    }
    return rows
      .map((r) => {
        const quadCls =
          r.quadrant === "FN"
            ? "wb-status-fail"
            : r.quadrant === "FP"
              ? "wb-status-warn"
              : "wb-status-pass";
        const traceHref = pid
          ? `/project/${encodeURIComponent(pid)}/traces/${encodeURIComponent(r.traceId)}`
          : "#";
        return `
          <tr data-sample-id="${escapeHtml(r.id)}" data-quadrant="${escapeHtml(r.quadrant)}">
            <td><code>${escapeHtml(r.itemCode)}</code></td>
            <td>${escapeHtml(r.title)}</td>
            <td class="${r.humanPass ? "wb-status-pass" : "wb-status-fail"}">${r.humanPass ? "合格" : "不合格"}</td>
            <td class="wb-num">${Number(r.judgeScore).toFixed(2)}</td>
            <td class="wb-num">${Number(r.reverseOrderScore).toFixed(2)}</td>
            <td><span class="${quadCls}">${escapeHtml(r.quadrantLabel)}</span></td>
            <td>
              <div>${escapeHtml(r.judgeReason || "")}</div>
              <div style="font-size: 11px; color: #86909c;">${escapeHtml(r.humanNote || "")}</div>
            </td>
            <td>
              <button type="button" class="wb-btn wb-btn-sm" data-toggle-human="${escapeHtml(r.id)}" aria-label="切换样本 ${escapeHtml(r.itemCode)} 的人工金标结论">
                改为${r.humanPass ? "不合格" : "合格"}
              </button>
            </td>
            <td>
              <a class="wb-inline-link" href="${escapeHtml(traceHref)}">查看瀑布流</a>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function updateSliderLiveDom(nextThreshold) {
    activeThreshold = Number(nextThreshold);
    const cal = computeCalibrationClient(calibrationSamples, activeThreshold);
    const shownSamples = sampleFilter === "all" ? cal.rows : cal.disagreements;

    const disp = document.getElementById("wb-threshold-display");
    if (disp) disp.textContent = cal.threshold.toFixed(2);

    const agreeEl = document.getElementById("wb-cal-agree-rate");
    if (agreeEl) agreeEl.textContent = `${cal.agreementRate.toFixed(1)}%`;

    const kappaEl = document.getElementById("wb-cal-kappa");
    if (kappaEl) {
      kappaEl.textContent = cal.kappa.toFixed(3);
      kappaEl.className = cal.kappaQualified ? "wb-status-pass" : "wb-status-warn";
    }

    const biasEl = document.getElementById("wb-cal-bias");
    if (biasEl) biasEl.textContent = `${cal.positionBiasRate.toFixed(1)}%`;

    const kpiVal = document.getElementById("wb-kpi-kappa-val");
    if (kpiVal) {
      kpiVal.textContent = `科恩系数 ${cal.kappa.toFixed(3)} · ${cal.kappaQualified ? "达标" : "待调优"}`;
      kpiVal.className = `wb-kpi-value ${cal.kappaQualified ? "wb-status-pass" : "wb-status-warn"}`;
    }
    const kpiFoot = document.getElementById("wb-kpi-kappa-foot");
    if (kpiFoot) {
      kpiFoot.textContent = `人机一致率 ${cal.agreementRate.toFixed(1)}% · 正反序偏置 ${cal.positionBiasRate.toFixed(1)}% · 采样温度零度锁定`;
    }

    const tpEl = document.getElementById("wb-mat-tp");
    const fpEl = document.getElementById("wb-mat-fp");
    const fnEl = document.getElementById("wb-mat-fn");
    const tnEl = document.getElementById("wb-mat-tn");
    if (tpEl) tpEl.textContent = String(cal.matrix.tp);
    if (fpEl) {
      fpEl.textContent = String(cal.matrix.fp);
      fpEl.className = cal.matrix.fp > 0 ? "wb-status-warn" : "";
    }
    if (fnEl) {
      fnEl.textContent = String(cal.matrix.fn);
      fnEl.className = cal.matrix.fn > 0 ? "wb-status-fail" : "";
    }
    if (tnEl) tnEl.textContent = String(cal.matrix.tn);

    const disagreeCount = document.getElementById("wb-disagree-count");
    if (disagreeCount) disagreeCount.textContent = String(cal.disagreements.length);

    const tbody = document.getElementById("wb-calibration-tbody");
    if (tbody) {
      tbody.innerHTML = renderCalibrationRowsHtml(shownSamples, activePid);
      bindCalibrationRowButtons();
    }
  }

  function bindCalibrationRowButtons() {
    document.querySelectorAll("[data-toggle-human]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const sampleId = btn.getAttribute("data-toggle-human");
        const current = calibrationSamples.find((s) => s.id === sampleId);
        if (!current) return;
        btn.disabled = true;
        try {
          const res = await apiFetch("/workbench/api/calibration", {
            method: "POST",
            body: {
              projectId: activePid,
              threshold: activeThreshold,
              sampleUpdate: {
                id: sampleId,
                humanPass: !current.humanPass,
              },
            },
          });
          calibrationSamples = res?.metrics?.rows || calibrationSamples;
          renderPage();
        } catch (err) {
          evalNotice = `更新人工金标失败：${err.message}`;
          renderPage();
        }
      });
    });
  }

  function bindEvents() {
    const recentSelect = document.getElementById("wb-select-recent-trace");
    const traceInput = document.getElementById("wb-eval-trace-id");
    if (recentSelect && traceInput) {
      recentSelect.addEventListener("change", () => {
        if (recentSelect.value) {
          traceInput.value = recentSelect.value;
        }
      });
    }

    const saveRulesBtn = document.getElementById("wb-btn-save-rules");
    if (saveRulesBtn) {
      saveRulesBtn.addEventListener("click", async () => {
        saveRulesBtn.disabled = true;
        try {
          const idealMaxSteps = Number(document.getElementById("wb-rule-max-steps")?.value || 8);
          const sandboxRoot = document.getElementById("wb-rule-sandbox-root")?.value || "";
          const requiredTools = document.getElementById("wb-rule-required-tools")?.value || "";
          const forbiddenTools = document.getElementById("wb-rule-forbidden-tools")?.value || "";
          const outputJsonRequiredFields = document.getElementById("wb-rule-json-fields")?.value || "";
          const requiresEdit = document.getElementById("wb-rule-requires-edit")?.value !== "false";
          const treatForbiddenAsP0 = Boolean(document.getElementById("wb-rule-forbidden-p0")?.checked);

          const res = await apiFetch("/workbench/api/evaluators/rules-config", {
            method: "POST",
            body: {
              projectId: activePid,
              idealMaxSteps,
              sandboxRoot,
              requiredTools,
              forbiddenTools,
              outputJsonRequiredFields,
              requiresEdit,
              treatForbiddenAsP0,
            },
          });
          ruleConfig = res.ruleConfig || ruleConfig;
          ruleSaveNotice = "项目轨迹硬规则策略已保存并立即生效。";
          renderPage();
        } catch (err) {
          ruleSaveNotice = `保存规则策略失败：${err.message}`;
          renderPage();
        }
      });
    }

    const runTraceEval = async (dryRun) => {
      const targetTid = String(document.getElementById("wb-eval-trace-id")?.value || "").trim();
      const exitCode = Number(document.getElementById("wb-eval-exit-code")?.value || 0);
      if (!targetTid) {
        evalNotice = "请先选择或输入一条调用链路编号。";
        renderPage();
        return;
      }
      const btnDry = document.getElementById("wb-btn-dry-run");
      const btnWrite = document.getElementById("wb-btn-formal-write");
      if (btnDry) btnDry.disabled = true;
      if (btnWrite) btnWrite.disabled = true;
      try {
        const res = await apiFetch("/workbench/api/evaluate-trace", {
          method: "POST",
          body: {
            projectId: activePid,
            traceId: targetTid,
            dryRun,
            sandboxExitCode: exitCode,
          },
        });
        lastEvalResult = res;
        evalNotice = dryRun
          ? `已完成链路 ${targetTid.slice(0, 12)}… 的毫秒级零副作用试跑预览。`
          : `已正式落盘 ${res.writtenCount} 项评分（时间戳锚定于根观测起点）${res.p0Violated ? "，并同步联动安全红线复核队列" : ""}。`;
        renderPage();
      } catch (err) {
        evalNotice = `轨迹评估执行失败：${err.message}`;
        renderPage();
      }
    };

    const btnDryRun = document.getElementById("wb-btn-dry-run");
    if (btnDryRun) btnDryRun.addEventListener("click", () => runTraceEval(true));

    const btnFormalWrite = document.getElementById("wb-btn-formal-write");
    if (btnFormalWrite) btnFormalWrite.addEventListener("click", () => runTraceEval(false));

    const slider = document.getElementById("wb-threshold-slider");
    if (slider) {
      slider.addEventListener("input", () => {
        updateSliderLiveDom(slider.value);
      });
      slider.addEventListener("change", () => {
        updateSliderLiveDom(slider.value);
      });
    }

    const saveThresholdBtn = document.getElementById("wb-btn-save-threshold");
    if (saveThresholdBtn) {
      saveThresholdBtn.addEventListener("click", async () => {
        saveThresholdBtn.disabled = true;
        try {
          const res = await apiFetch("/workbench/api/calibration", {
            method: "POST",
            body: {
              projectId: activePid,
              threshold: activeThreshold,
            },
          });
          calibrationSamples = res?.metrics?.rows || calibrationSamples;
          activeThreshold = Number(res?.calibration?.threshold || activeThreshold);
          saveThresholdBtn.textContent = "已保存阈值";
          setTimeout(() => {
            renderPage();
          }, 800);
        } catch (err) {
          evalNotice = `保存准入阈值失败：${err.message}`;
          renderPage();
        }
      });
    }

    document.querySelectorAll("[data-cal-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        sampleFilter = btn.getAttribute("data-cal-filter") || "disagreements";
        renderPage();
      });
    });

    bindCalibrationRowButtons();
  }

  renderPage();

  // Auto-run initial Dry-Run preview if a real traceId is present so the right pane is immediately rich & informative
  if (defaultTraceId) {
    try {
      lastEvalResult = await apiFetch("/workbench/api/evaluate-trace", {
        method: "POST",
        body: {
          projectId: activePid,
          traceId: defaultTraceId,
          dryRun: true,
          sandboxExitCode: 0,
        },
      });
      renderPage();
    } catch {
      // Keep clean empty preview state if project has no traces yet
    }
  }
}

initEvaluatorsPage();
