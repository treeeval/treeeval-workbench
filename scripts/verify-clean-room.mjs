#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const FORBIDDEN_MEDIA_RE = /\.(mp4|mov|avi|mkv|webm|wav|mp3|flac|m4a|ogg)$/i;
const FORBIDDEN_ENV_RE = /(^|\/)\.env(\.|$)/i;
const ALLOWED_ENV_TEMPLATE_RE = /\.env\.(example|sample|template)$/i;
const LOCAL_USER_PATH_RE = /\/Users\/[A-Za-z0-9._-]+\//;

const SECRET_PATTERNS = [
  { name: "github_pat", re: /\b(ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/ },
  { name: "openai_or_api_sk", re: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { name: "google_api_key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "aws_access_key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "slack_token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: "private_key_pem", re: /-----BEGIN (RSA |EC |OPENSSH |PRIVATE )?PRIVATE KEY-----/ },
];

const errors = [];

for (const probe of [".env", "__probe__.mp4", "__probe__.wav"]) {
  try {
    execFileSync("git", ["check-ignore", "-q", probe], { cwd: REPO_ROOT });
  } catch {
    errors.push(`.gitignore does not ignore ${probe}`);
  }
}

const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: REPO_ROOT, encoding: "utf8" })
  .split("\0")
  .filter(Boolean);

for (const rel of tracked) {
  const full = path.join(REPO_ROOT, rel);
  if (!fs.existsSync(full)) continue;
  const st = fs.statSync(full);
  if (!st.isFile()) continue;

  if (FORBIDDEN_ENV_RE.test(rel) && !ALLOWED_ENV_TEMPLATE_RE.test(rel)) {
    errors.push(`Forbidden .env file tracked: ${rel}`);
  }
  if (FORBIDDEN_MEDIA_RE.test(rel)) {
    errors.push(`Forbidden media binary tracked: ${rel}`);
  }
  if (st.size > MAX_FILE_BYTES) {
    errors.push(`Oversized file (>10MB): ${rel} (${st.size} bytes)`);
  }

  if (st.size <= 2 * 1024 * 1024) {
    const buf = fs.readFileSync(full);
    if (!buf.subarray(0, 4096).includes(0)) {
      const text = buf.toString("utf8");
      for (const pat of SECRET_PATTERNS) {
        if (pat.re.test(text)) {
          errors.push(`Secret pattern '${pat.name}' detected in ${rel}`);
        }
      }
      if (LOCAL_USER_PATH_RE.test(text) && rel !== "scripts/verify-clean-room.mjs") {
        errors.push(`Personal local path '/Users/...' detected in ${rel}`);
      }

      if (rel.endsWith(".md")) {
        const mdRe = /!?\[[^\]]*\]\(([^)]+)\)/g;
        let m;
        while ((m = mdRe.exec(text))) {
          const rawTarget = m[1].trim().split(/\s+/)[0];
          if (
            !rawTarget ||
            rawTarget.startsWith("http://") ||
            rawTarget.startsWith("https://") ||
            rawTarget.startsWith("mailto:") ||
            rawTarget.startsWith("#")
          ) {
            continue;
          }
          const cleanRel = rawTarget.split("#")[0].split("?")[0];
          if (!cleanRel) continue;
          const resolved = path.resolve(path.dirname(full), cleanRel);
          if (!fs.existsSync(resolved)) {
            errors.push(`Broken relative link in ${rel}: ${rawTarget}`);
          }
        }
      }
    }
  }
}

if (errors.length > 0) {
  console.error("[clean-room] FAILED:");
  for (const e of errors) console.error("  -", e);
  process.exit(1);
}

console.log(`[clean-room] PASS — scanned ${tracked.length} tracked files (0 secrets, 0 personal paths, 0 broken doc links)`);
