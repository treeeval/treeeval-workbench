import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_CALIBRATION_SAMPLES, computeCalibrationMetrics } from "../../src/workbench/calibration.js";
import { redactScoreComment } from "../../src/workbench/evaluators.js";
import {
  buildTrajectoryStepPreview,
  evaluateCustomToolRules,
  evaluateFullTrajectory,
} from "../../src/workbench/trajectory-rules.js";

test("M2 custom tool policy detects forbidden tool, missing required tool, and JSON schema contract", () => {
  const baseObs = [
    {
      id: "root-1",
      type: "AGENT",
      isRootObservation: true,
      startTime: "2026-12-04T09:00:00.000Z",
      output: JSON.stringify({ summary: "ok", changedFiles: ["src/a.js"] }),
    },
    {
      id: "tool-read",
      parentObservationId: "root-1",
      type: "TOOL",
      name: "read_file",
      startTime: "2026-12-04T09:00:01.000Z",
      input: { path: "src/a.js" },
    },
    {
      id: "tool-danger",
      parentObservationId: "root-1",
      type: "TOOL",
      name: "sudo_exec",
      startTime: "2026-12-04T09:00:02.000Z",
      input: { cmd: "id" },
    },
  ];

  // 1. Forbidden tool triggers 0 and escalates to P0 when treatForbiddenAsP0 is enabled
  const fullForbidden = evaluateFullTrajectory({
    observations: baseObs,
    sandboxExitCode: 0,
    requiresEdit: false,
    customToolRules: {
      forbiddenTools: ["sudo_exec"],
      treatForbiddenAsP0: true,
    },
  });
  assert.equal(fullForbidden.p0Violated, true);
  assert.equal(fullForbidden.p0ReasonCode, "FORBIDDEN_TOOL_CALLED");
  const p0Score = fullForbidden.scores.find((s) => s.name === "p0_security_redline");
  assert.equal(p0Score.value, 0);
  assert.equal(p0Score.observationId, "root-1");
  assert.equal(p0Score.targetObservationId, "tool-danger");

  // 2. Missing required tool
  const missingReq = evaluateCustomToolRules(
    baseObs.slice(0, 2),
    { requiredTools: ["read_file", "run_linter"], forbiddenTools: [] },
    { rootObservationId: "root-1" },
  );
  assert.equal(missingReq.value, 0);
  assert.equal(missingReq.reasonCode, "MISSING_REQUIRED_TOOL");

  // 3. Output JSON missing required field
  const badJson = evaluateCustomToolRules(
    baseObs.slice(0, 2),
    { outputJsonRequiredFields: ["summary", "missingKey"] },
    { rootObservationId: "root-1" },
  );
  assert.equal(badJson.value, 0);
  assert.equal(badJson.reasonCode, "MISSING_OUTPUT_JSON_FIELD");

  // 4. Clean pass + step timeline preview
  const okRule = evaluateCustomToolRules(
    baseObs.slice(0, 2),
    { requiredTools: ["read_file"], outputJsonRequiredFields: ["summary", "changedFiles"] },
    { rootObservationId: "root-1" },
  );
  assert.equal(okRule.value, 1);
  const preview = buildTrajectoryStepPreview(baseObs);
  assert.equal(preview.length, 3);
  assert.equal(preview[1].category, "read");
});

test("M2 calibration matrix computes Agreement Rate, Cohen's Kappa, and FP/FN shifts across thresholds", () => {
  // Default threshold 0.80 on golden set: 19/20 agreed (1 FP: cal-11 has score 0.78 & humanPass true)
  const m80 = computeCalibrationMetrics(DEFAULT_CALIBRATION_SAMPLES, 0.8);
  assert.equal(m80.total, 20);
  assert.equal(m80.matrix.tp, 8);
  assert.equal(m80.matrix.fp, 1);
  assert.equal(m80.matrix.fn, 0);
  assert.equal(m80.matrix.tn, 11);
  assert.equal(m80.agreementRate, 95);
  assert.equal(m80.kappa >= 0.85, true);
  assert.equal(m80.kappaQualified, true);

  // Strict threshold 0.90 increases FP (overly strict rejections)
  const m90 = computeCalibrationMetrics(DEFAULT_CALIBRATION_SAMPLES, 0.9);
  assert.equal(m90.matrix.fp > m80.matrix.fp, true);
  assert.equal(m90.matrix.fn, 0);

  // Lenient threshold 0.60 increases FN (lenient false passes on cal-13 0.65 & cal-14 0.74)
  const m60 = computeCalibrationMetrics(DEFAULT_CALIBRATION_SAMPLES, 0.6);
  assert.equal(m60.matrix.fn >= 2, true);
  assert.equal(m60.matrix.fp, 0);

  // Comment secret redaction
  const mockSk = "sk-" + "liveSecretKey1234567890";
  const mockPk = "pk-lf-" + "abcd12345678";
  assert.equal(
    redactScoreComment(`输出了 ${mockSk} 与 ${mockPk}`),
    "输出了 [已脱敏凭据] 与 [已脱敏凭据]",
  );
});
