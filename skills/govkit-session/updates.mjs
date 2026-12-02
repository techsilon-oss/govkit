#!/usr/bin/env node
/**
 * updates — tell a team when its repo is behind the installed govkit, and when a newer govkit
 * exists (0.18.0, #82).
 *
 * Two questions, kept apart on purpose:
 *   1. Is the repo behind the installed plugin? govkit.json `govkitVersion` vs this plugin's
 *      version. No network: the session-start hook asks it every session (hooks/docs-freshness.mjs)
 *      and tells the session once per installed version.
 *   2. Is there a newer govkit than the one installed? govkit's latest public release, read at most
 *      once a day and cached in .git/govkit/. Network, so only `/govkit-session status` asks it,
 *      never the hook. It sends nothing about the repo: one GET of a public URL.
 *
 * govkit.json "updates": { "notice": false } silences 1; { "check": false } skips 2.
 *
 * Usage, from the repo root:
 *   node updates.mjs status    both answers, one line each (never fails: exit 0)
 *
 * Node built-ins and git only. GOVKIT_LATEST_URL overrides the release URL (tests).
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_JSON = resolve(HERE, "..", "..", ".claude-plugin", "plugin.json");
export const LATEST_URL = "https://api.github.com/repos/techsilon-oss/govkit/releases/latest";
const DAY = 24 * 3600 * 1000;

const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, "utf-8"));
  } catch {
    return null;
  }
};

/** "0.17.0" → [0, 17, 0]; null for anything that isn't X.Y.Z (with an optional v). */
export function parse(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v ?? "").trim());
  return m ? m.slice(1).map(Number) : null;
}
/** Negative when a < b, 0 when equal, positive when a > b. Unparseable compares as equal. */
export function compare(a, b) {
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export const installedVersion = () => readJson(PLUGIN_JSON)?.version ?? null;
export const releaseUrl = (path, version) => `https://github.com/techsilon-oss/govkit/blob/v${version}/${path}`;

/**
 * Question 1, the text for it, or null when there is nothing to say: the repo is current or
 * ahead, a version is unknown, or govkit.json turned the notice off.
 */
export function behindNotice(manifest, installed = installedVersion()) {
  if (manifest?.updates?.notice === false) return null;
  const repo = manifest?.govkitVersion;
  if (!parse(repo) || !parse(installed) || compare(repo, installed) >= 0) return null;
  return (
    `govkit: this repo's govkit files are from ${repo}; govkit ${installed} is installed. ` +
    "Tell the user once, in one line: run `/govkit-init --upgrade` to bring them up to date. " +
    `What changed: ${releaseUrl("CHANGELOG.md", installed)}. ` +
    `Releases with their own steps: ${releaseUrl("docs/UPGRADING.md", installed)}.`
  );
}

/** The repo's git dir, or null outside a repo. */
function gitDir(root) {
  try {
    return execFileSync("git", ["rev-parse", "--absolute-git-dir"], { cwd: root, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
}

/**
 * The hook's half of question 1: the notice, once per installed version for this clone. Remembers
 * the version it told in .git/govkit/update-notice.json, so a new release is told once again.
 */
export function noticeOnce(root, manifest, installed = installedVersion()) {
  const text = behindNotice(manifest, installed);
  if (!text) return null;
  const dir = gitDir(root);
  if (!dir) return text;
  const file = join(dir, "govkit", "update-notice.json");
  if (readJson(file)?.told === installed) return null;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ told: installed, at: new Date().toISOString() })}\n`);
  } catch {
    // can't remember it: say it anyway, every session, rather than never
  }
  return text;
}

/**
 * Question 2: govkit's latest release tag, from the cache when it is under a day old, else one GET.
 * Returns { latest, from: "cache" | "network" } or { latest: null, error }.
 */
export async function latestRelease(root, { now = Date.now(), url = process.env.GOVKIT_LATEST_URL ?? LATEST_URL } = {}) {
  const dir = gitDir(root);
  const cacheFile = dir ? join(dir, "govkit", "latest-release.json") : null;
  const cached = cacheFile ? readJson(cacheFile) : null;
  if (cached && parse(cached.latest) && now - Date.parse(cached.checkedAt) < DAY) return { latest: cached.latest, from: "cache" };
  try {
    const res = await fetch(url, { headers: { accept: "application/vnd.github+json", "user-agent": "govkit" }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return { latest: null, error: `HTTP ${res.status}` };
    const tag = String((await res.json())?.tag_name ?? "").replace(/^v/, "");
    if (!parse(tag)) return { latest: null, error: "no release tag in the answer" };
    if (cacheFile) {
      mkdirSync(dirname(cacheFile), { recursive: true });
      writeFileSync(cacheFile, `${JSON.stringify({ latest: tag, checkedAt: new Date(now).toISOString() })}\n`);
    }
    return { latest: tag, from: "network" };
  } catch (e) {
    return { latest: null, error: e?.name === "TimeoutError" ? "timed out" : (e?.message ?? String(e)) };
  }
}

/** Both answers as report lines, for /govkit-session status. */
export async function status(root = process.cwd(), opts = {}) {
  const manifest = readJson(join(root, "govkit.json"));
  const installed = opts.installed ?? installedVersion();
  const lines = [];
  const repo = manifest?.govkitVersion ?? null;
  if (!manifest) return ["govkit: no govkit.json here."];
  if (parse(repo) && parse(installed) && compare(repo, installed) < 0) {
    lines.push(`⬆️  This repo is on govkit ${repo}; ${installed} is installed. Run /govkit-init --upgrade. What changed: ${releaseUrl("CHANGELOG.md", installed)}`);
  } else {
    lines.push(`✅ This repo is on govkit ${repo ?? "(unknown)"}; ${installed ?? "(unknown)"} is installed.`);
  }
  if (manifest.updates?.check === false) {
    lines.push("⏭️  Newer releases: not checked (govkit.json updates.check is false).");
    return lines;
  }
  const r = await latestRelease(root, opts);
  if (!r.latest) lines.push(`ℹ️  Newer releases: could not check (${r.error}).`);
  else if (parse(installed) && compare(installed, r.latest) < 0) {
    lines.push(`🆕 govkit ${r.latest} is out; ${installed} is installed. Update the plugin (/plugin → govkit → Update, or: claude plugin update govkit), restart Claude Code, then run /govkit-init --upgrade.`);
  } else lines.push(`✅ No newer govkit release (latest: ${r.latest}).`);
  return lines;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [cmd] = process.argv.slice(2);
  if (cmd === "status") {
    for (const l of await status()) console.log(l);
  } else {
    console.error("usage: updates.mjs status");
    process.exit(2);
  }
}
