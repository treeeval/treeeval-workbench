import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const STATE_BY_CONFIG = new WeakMap();

export function resolveWorkbenchStateDir(config) {
  const configured = config?.workbenchStateDir ? String(config.workbenchStateDir).trim() : "";
  const fromEnv = process.env.WORKBENCH_STATE_DIR ? String(process.env.WORKBENCH_STATE_DIR).trim() : "";
  const raw =
    configured ||
    fromEnv ||
    path.join(os.tmpdir(), "zhiwei-workbench-state");
  return path.resolve(raw);
}

export async function ensureWorkbenchStateDir(config) {
  const dir = resolveWorkbenchStateDir(config);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.access(dir, fs.constants.W_OK);
  return dir;
}

export function getWorkbenchRuntimeState(config) {
  if (config && typeof config === "object" && STATE_BY_CONFIG.has(config)) {
    return STATE_BY_CONFIG.get(config);
  }
  const state = {
    stateDir: resolveWorkbenchStateDir(config),
    createdProjectsByUserOrg: new Map(), // `${userKey}::${orgId}` -> Map(projectId -> { id, name, orgId, orgName })
    projectKeysInMemory: new Map(), // projectId -> { publicKey, secretKey } (ephemeral memory only, never persisted to disk)
    projectLocks: new Map(), // projectId -> Promise chain
  };
  if (config && typeof config === "object") {
    STATE_BY_CONFIG.set(config, state);
  }
  return state;
}

export function recordRuntimeProject(runtimeState, userKey, orgId, orgName, project) {
  if (!runtimeState || !userKey || !orgId || !project?.id) return;
  const bucketKey = `${userKey}::${orgId}`;
  if (!runtimeState.createdProjectsByUserOrg.has(bucketKey)) {
    runtimeState.createdProjectsByUserOrg.set(bucketKey, new Map());
  }
  runtimeState.createdProjectsByUserOrg.get(bucketKey).set(project.id, {
    id: project.id,
    name: project.name || project.id,
    orgId,
    orgName: orgName || orgId,
  });
}

export function getRuntimeProjectsForUserOrg(runtimeState, userKey, orgId) {
  if (!runtimeState || !userKey || !orgId) return [];
  const bucketKey = `${userKey}::${orgId}`;
  const map = runtimeState.createdProjectsByUserOrg.get(bucketKey);
  return map ? [...map.values()] : [];
}

function safeFileKey(key) {
  return String(key || "default").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}

export async function readStateJson(config, namespace, key, fallback = null) {
  const dir = path.join(resolveWorkbenchStateDir(config), safeFileKey(namespace));
  const filePath = path.resolve(dir, `${safeFileKey(key)}.json`);
  if (!filePath.startsWith(dir + path.sep)) {
    throw new Error("Invalid state path");
  }
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function writeStateJson(config, namespace, key, value) {
  const rootDir = await ensureWorkbenchStateDir(config);
  const dir = path.join(rootDir, safeFileKey(namespace));
  const filePath = path.resolve(dir, `${safeFileKey(key)}.json`);
  if (!filePath.startsWith(dir + path.sep)) {
    throw new Error("Invalid state path");
  }
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  await fs.rename(tmpPath, filePath);
}
