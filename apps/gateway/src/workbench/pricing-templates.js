import { fetchAllModels } from "./upstream-client.js";

export const DEFAULT_FX_RATE = 7.2;

export const DOMESTIC_MODEL_TEMPLATES = [
  {
    id: "kimi-for-coding",
    modelName: "kimi-for-coding",
    label: "Kimi 编码模型 (kimi-for-coding / Kimi-K2)",
    matchPattern: "(?i)^(kimi-for-coding|kimi-coding/kimi-for-coding|kimi-k2.*)$",
    cnyInputPerMillion: 14.4,
    cnyOutputPerMillion: 57.6,
    usdInputPerMillion: 2.0,
    usdOutputPerMillion: 8.0,
  },
  {
    id: "DeepSeek-V3",
    modelName: "DeepSeek-V3",
    label: "DeepSeek-V3 (deepseek-chat)",
    matchPattern: "(?i)^(deepseek-v3|deepseek-chat).*$",
    cnyInputPerMillion: 2.0,
    cnyOutputPerMillion: 8.0,
    usdInputPerMillion: 0.28,
    usdOutputPerMillion: 1.11,
  },
  {
    id: "DeepSeek-R1",
    modelName: "DeepSeek-R1",
    label: "DeepSeek-R1 (deepseek-reasoner)",
    matchPattern: "(?i)^(deepseek-r1|deepseek-reasoner).*$",
    cnyInputPerMillion: 4.0,
    cnyOutputPerMillion: 16.0,
    usdInputPerMillion: 0.56,
    usdOutputPerMillion: 2.22,
  },
  {
    id: "Qwen2.5-72B-Instruct",
    modelName: "Qwen2.5-72B-Instruct",
    label: "通义千问 Qwen2.5-72B-Instruct",
    matchPattern: "(?i)^qwen2\\.5-72b.*$",
    cnyInputPerMillion: 4.0,
    cnyOutputPerMillion: 12.0,
    usdInputPerMillion: 0.56,
    usdOutputPerMillion: 1.67,
  },
  {
    id: "Doubao-1.5-Pro",
    modelName: "Doubao-1.5-Pro",
    label: "豆包 Doubao-1.5-Pro",
    matchPattern: "(?i)^doubao-1[.-]5-pro.*$",
    cnyInputPerMillion: 0.8,
    cnyOutputPerMillion: 2.0,
    usdInputPerMillion: 0.11,
    usdOutputPerMillion: 0.28,
  },
];

export function convertMillionTokenPrice({
  inputPerMillion,
  outputPerMillion,
  currency = "CNY",
  fxRate = DEFAULT_FX_RATE,
  normalizeToUsd = true,
}) {
  const inRaw = Math.max(0, Number(inputPerMillion) || 0);
  const outRaw = Math.max(0, Number(outputPerMillion) || 0);
  const upperCurrency = String(currency || "CNY").toUpperCase() === "USD" ? "USD" : "CNY";
  const safeFx = Number(fxRate) > 0 ? Number(fxRate) : DEFAULT_FX_RATE;

  const directInputPerToken = Number((inRaw / 1_000_000).toFixed(12));
  const directOutputPerToken = Number((outRaw / 1_000_000).toFixed(12));

  let storedInputPrice = directInputPerToken;
  let storedOutputPrice = directOutputPerToken;
  if (upperCurrency === "CNY" && normalizeToUsd) {
    storedInputPrice = Number((inRaw / safeFx / 1_000_000).toFixed(12));
    storedOutputPrice = Number((outRaw / safeFx / 1_000_000).toFixed(12));
  }

  return {
    currency: upperCurrency,
    fxRate: safeFx,
    inputPerMillion: inRaw,
    outputPerMillion: outRaw,
    directInputPerToken,
    directOutputPerToken,
    inputPrice: storedInputPrice,
    outputPrice: storedOutputPrice,
  };
}

export function buildDefaultMatchPattern(modelName) {
  const trimmed = String(modelName || "").trim();
  const tpl = DOMESTIC_MODEL_TEMPLATES.find(
    (item) => item.modelName.toLowerCase() === trimmed.toLowerCase() || item.id.toLowerCase() === trimmed.toLowerCase(),
  );
  if (tpl) return tpl.matchPattern;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return `(?i)^${escaped}$`;
}

export function matchesModelDefinition(modelDef, modelName) {
  if (!modelDef || !modelName) return false;
  const target = String(modelName).trim();
  if (!target) return false;
  if (String(modelDef.modelName || "").toLowerCase() === target.toLowerCase()) return true;
  const rawPattern = String(modelDef.matchPattern || "").trim();
  if (!rawPattern) return false;
  let flags = "";
  let body = rawPattern;
  if (body.startsWith("(?i)")) {
    flags = "i";
    body = body.slice(4);
  }
  try {
    return new RegExp(body, flags).test(target);
  } catch {
    return false;
  }
}

export async function upsertModelsWithPagination(api, specs, options = {}) {
  const { currency = "CNY", fxRate = DEFAULT_FX_RATE, normalizeToUsd = true, replaceProjectCustom = false } = options;
  const allModels = await fetchAllModels(api);
  const byLowerName = new Map();
  for (const m of allModels) {
    if (m?.modelName) {
      byLowerName.set(String(m.modelName).toLowerCase(), m);
    }
  }

  const results = [];
  for (const spec of specs) {
    const modelName = String(spec.modelName || "").trim();
    if (!modelName) continue;
    const converted = convertMillionTokenPrice({
      inputPerMillion: spec.inputPerMillion,
      outputPerMillion: spec.outputPerMillion,
      currency: spec.currency || currency,
      fxRate: spec.fxRate || fxRate,
      normalizeToUsd: spec.normalizeToUsd ?? normalizeToUsd,
    });
    const matchPattern = String(spec.matchPattern || "").trim() || buildDefaultMatchPattern(modelName);
    const existing = byLowerName.get(modelName.toLowerCase());

    if (existing && !replaceProjectCustom) {
      results.push({
        modelName,
        status: "exists",
        id: existing.id || null,
        matchPattern: existing.matchPattern || matchPattern,
        inputPrice: existing.inputPrice ?? converted.inputPrice,
        outputPrice: existing.outputPrice ?? converted.outputPrice,
        converted,
      });
      continue;
    }

    if (existing && replaceProjectCustom && existing.id && existing.isLangfuseManaged === false) {
      await api.request("DELETE", `/api/public/models/${encodeURIComponent(existing.id)}`).catch(() => {});
    } else if (existing) {
      results.push({
        modelName,
        status: "exists",
        id: existing.id || null,
        matchPattern: existing.matchPattern || matchPattern,
        inputPrice: existing.inputPrice ?? converted.inputPrice,
        outputPrice: existing.outputPrice ?? converted.outputPrice,
        converted,
      });
      continue;
    }

    const createRes = await api.request("POST", "/api/public/models", {
      modelName,
      matchPattern,
      inputPrice: converted.inputPrice,
      outputPrice: converted.outputPrice,
      unit: "TOKENS",
    });

    if (!createRes.ok && !/already exists/i.test(createRes.text)) {
      throw new Error(`写入模型单价 ${modelName} 失败 (HTTP ${createRes.status})`);
    }

    const createdModel = createRes.ok ? createRes.json : existing || { modelName, matchPattern };
    byLowerName.set(modelName.toLowerCase(), createdModel);
    results.push({
      modelName,
      status: createRes.ok ? "created" : "exists",
      id: createdModel?.id || null,
      matchPattern,
      inputPrice: converted.inputPrice,
      outputPrice: converted.outputPrice,
      converted,
    });
  }

  return {
    scannedTotal: allModels.length,
    results,
  };
}
