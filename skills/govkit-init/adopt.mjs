#!/usr/bin/env node
/**
 * adopt — bring govkit into a repo that already has its own guardrails (0.19.0, #84).
 *
 * Such a repo often has the same checks under other names or in another language
 * (scripts/docs-sync-check.ts, a husky hook, its own docs-audit workflow). A plain /govkit-init
 * skips only files with govkit's exact names, so it would add a second copy of each check. Adopt
 * finds the equivalents by PURPOSE, and writes govkit.json only: each confirmed equivalent is a
 * guardrail turned off with a reason that names the repo's own file. The doctor then reads it as a
 * decision, --upgrade and the update notice work, and no file of the repo's is touched.
 *
 * Usage, from the repo root:
 *   node adopt.mjs plan [--json]                      what it found, by guardrail (read-only)
 *   node adopt.mjs write [--keep <g>]... [--skip <g>]...
 *       writes govkit.json. Every found equivalent is skipped, unless --keep names it (the match
 *       was wrong: the guardrail stays on and the doctor reports it as missing). --skip turns off
 *       a guardrail nothing was found for, with the reason "turned off when adopting".
 *
 * Refuses when govkit.json exists: that repo upgrades with /govkit-init --upgrade instead.
 * Node built-ins and git only.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { detectPackageManager } from "./package-manager.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = join(HERE, "templates", "govkit.json");
const PLUGIN_JSON = resolve(HERE, "..", "..", ".claude-plugin", "plugin.json");

const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, "utf-8"));
  } catch {
    return null;
  }
};
const git = (root, ...args) => {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
};

/** The repo's files: tracked, plus untracked ones git doesn't ignore. */
function files(root) {
  const out = git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard");
  return out ? out.split("\0").filter(Boolean) : [];
}

// Each rule: a guardrail, and how to recognise a file or a package.json script that does its job.
// Paths are matched case-insensitively against the repo-relative path.
const SCRIPT_EXT = String.raw`\.(?:[cm]?[jt]s|sh|py)$`;
const RULES = [
  {
    guardrail: "release-gate",
    what: "a local release gate (runs the CI checks when CI can't)",
    paths: [new RegExp(String.raw`(^|/)release[-_]?gate${SCRIPT_EXT}`, "i")],
    scripts: [/^release[-:]?gate\b/i],
  },
  {
    guardrail: "ci",
    what: "a CI workflow that runs the tests",
    paths: [/^\.github\/workflows\/(?!govkit-)[^/]+\.ya?ml$/i, /^\.gitlab-ci\.yml$/i, /^azure-pipelines\.ya?ml$/i, /^\.circleci\/config\.yml$/i],
    contentMustMatch: /\b(test|vitest|jest|pytest|go test|cargo test)\b/i,
  },
  {
    guardrail: "pre-push-hook",
    what: "git hooks that guard pushes or commits",
    paths: [/^\.husky\/(pre-push|pre-commit)$/i, /^\.?lefthook\.ya?ml$/i, /^\.pre-commit-config\.yaml$/i, /^\.githooks\/pre-push$/i],
    packageKeys: ["simple-git-hooks", "husky"],
  },
  {
    guardrail: "doc-sync",
    what: "a check that code changes come with their docs",
    paths: [
      new RegExp(String.raw`(^|/)(sdlc[-_]?docs|docs?[-_]?(sync|audit)|doc[-_]?sync)(?![-_]?check)[^/]*${SCRIPT_EXT}`, "i"),
      /(^|\/)source[-_]doc[-_]map\.json$/i,
      /^\.github\/workflows\/(?!govkit-)[^/]*(doc[-_]?(sync|audit)|docs[-_]?(sync|audit)|sdlc[-_]?docs)[^/]*\.ya?ml$/i,
    ],
    scripts: [/^(docsync|sdlc-docs|docs?[-:]?audit)\b/i],
  },
  {
    guardrail: "docs-sync-check",
    what: "a check that the status docs are not stale",
    paths: [new RegExp(String.raw`(^|/)(docs?[-_]?sync[-_]?check|docs?[-_]?freshness|freshness[-_]?check)${SCRIPT_EXT}`, "i")],
    scripts: [/^docs?:(sync-check|freshness)\b/i],
  },
  {
    guardrail: "versioning",
    what: "release versioning (bump and tag)",
    paths: [
      new RegExp(String.raw`(^|/)release[-_]?version${SCRIPT_EXT}`, "i"),
      /^\.changeset\/config\.json$/i,
      /^\.?release-please-config\.json$/i,
      /^\.releaserc(\.(json|ya?ml|js|cjs))?$/i,
      /^release\.config\.[cm]?js$/i,
    ],
    scripts: [/^release:(status|bump|tag)\b/i, /^version:(bump|tag)\b/i],
  },
  {
    guardrail: "supabase-account",
    what: "a guard that Supabase commands run against the right account",
    paths: [new RegExp(String.raw`^scripts/supabase${SCRIPT_EXT}`, "i"), /^supabase\/projects\.json$/i],
    scripts: [/^supabase:whoami\b/i],
  },
];

/** Status docs a repo may already keep: the trackers module points at them instead of adding its own. */
const TRACKER_DOCS = [
  /^CLAUDE\.md$/i,
  /^AGENTS\.md$/i,
  /^docs\/PROJECT-HUB\.md$/i,
  /^docs\/PRIORITY-ROADMAP\.md$/i,
  /^tasks\/NEXT_PRIORITIES\.md$/i,
  /^(docs\/)?ROADMAP\.md$/i,
  /^(docs\/)?STATUS\.md$/i,
];
const RULE_FILES = /^(CLAUDE|AGENTS)\.md$/i; // rules, not status: never a bootstrap doc
const GOVKIT_DOCS = /^docs\/(PROJECT-HUB|PRIORITY-ROADMAP)\.md$/i;

/** The repo's own status docs, when it keeps none of govkit's; else none (0.26.0, #102). */
const ownStatusDocs = (trackers) =>
  trackers.some((t) => GOVKIT_DOCS.test(t)) ? [] : trackers.filter((t) => !RULE_FILES.test(t));

/**
 * What the repo already has, by guardrail. Read-only.
 * Returns { refused?, project, branches, found: [{ guardrail, what, matches: [{ path, why }] }],
 *           trackers: [paths], sessionSteps: bool, docsKit: bool, supabase: bool }
 */
export function plan(root = process.cwd()) {
  if (existsSync(join(root, "govkit.json"))) {
    return { refused: "govkit.json already exists: this repo uses govkit. Run /govkit-init --upgrade instead." };
  }
  const all = files(root);
  const pkg = readJson(join(root, "package.json")) ?? {};
  const scripts = pkg.scripts ?? {};
  const found = [];
  for (const rule of RULES) {
    const matches = [];
    for (const f of all) {
      if (!rule.paths.some((re) => re.test(f))) continue;
      if (rule.contentMustMatch) {
        let text = "";
        try {
          text = readFileSync(join(root, f), "utf-8");
        } catch {
          continue;
        }
        if (!rule.contentMustMatch.test(text)) continue;
      }
      matches.push({ path: f, why: "file" });
    }
    for (const [key, value] of Object.entries(scripts)) {
      if ((rule.scripts ?? []).some((re) => re.test(key))) matches.push({ path: `package.json script "${key}"`, why: String(value) });
    }
    for (const key of rule.packageKeys ?? []) {
      if (pkg[key] !== undefined) matches.push({ path: `package.json "${key}"`, why: "config" });
    }
    const hooksPath = rule.guardrail === "pre-push-hook" ? git(root, "config", "--get", "core.hooksPath") : "";
    if (hooksPath && hooksPath !== ".githooks") matches.push({ path: `git config core.hooksPath = ${hooksPath}`, why: "config" });
    if (matches.length) found.push({ guardrail: rule.guardrail, what: rule.what, matches });
  }
  const trackers = all.filter((f) => TRACKER_DOCS.some((re) => re.test(f)));
  const branch = (ref) => git(root, "rev-parse", "--verify", "--quiet", `refs/heads/${ref}`) || git(root, "rev-parse", "--verify", "--quiet", `refs/remotes/origin/${ref}`);
  const originHead = git(root, "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD").replace(/^origin\//, "");
  const trunk = branch("main") ? "main" : branch("master") ? "master" : null;
  // A host's default branch is often the working branch. It is the release branch only when no
  // main or master stands behind it (#102).
  const release = originHead && !(trunk && /^dev(elop)?$/.test(originHead)) ? originHead : (trunk ?? "main");
  const working = branch("dev") ? "dev" : branch("develop") ? "develop" : release;
  return {
    project: typeof pkg.name === "string" && pkg.name ? pkg.name : basename(resolve(root)),
    branches: { working, release },
    found,
    trackers,
    statusDocs: ownStatusDocs(trackers),
    packageManager: detectPackageManager(root),
    lessons: existsSync(join(root, "docs/LESSONS.md")),
    sessionSteps: existsSync(join(root, ".govkit/session.md")),
    docsKit: existsSync(join(root, "docs-kit.json")),
    supabase: existsSync(join(root, "supabase")),
  };
}

/**
 * The govkit.json adopt writes, as an object. Every found equivalent is turned off with a reason
 * naming the repo's own file(s), unless `keep` lists it. `skip` turns off others.
 */
export function manifestFor(p, { keep = [], skip = [], version = readJson(PLUGIN_JSON)?.version ?? "0.0.0", today = new Date().toISOString().slice(0, 10) } = {}) {
  const text = readFileSync(TEMPLATE, "utf-8")
    .replaceAll("{{GOVKIT_VERSION}}", version)
    .replaceAll("{{PROJECT_NAME}}", p.project)
    .replaceAll("{{DEPLOY_TARGET}}", "(not set)")
    .replaceAll("{{PACKAGE_MANAGER}}", p.packageManager ?? "npm");
  const m = JSON.parse(text);
  if (p.statusDocs?.length) m.project.statusDocs = p.statusDocs;
  const off = (g, reason) => {
    m.guardrails[g] = { ...m.guardrails[g], enabled: false, skippedReason: reason };
  };
  for (const f of p.found) {
    if (keep.includes(f.guardrail)) continue;
    const names = f.matches.map((x) => x.path);
    off(f.guardrail, `Covered by the repo's own ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""} (adopted ${today}).`);
  }
  for (const g of skip) {
    if (!m.guardrails[g]) throw new Error(`no guardrail named "${g}"`);
    if (m.guardrails[g].enabled !== false) off(g, `Turned off when adopting govkit (${today}).`);
  }
  // Supabase: off when the repo doesn't use it at all, like init's own default.
  if (!p.supabase && m.guardrails["supabase-account"]?.enabled !== false) off("supabase-account", "The repo does not use Supabase.");
  // Trackers can't be turned off: point them at the repo's own status docs when it has any.
  // The lessons file and the handoff archive are govkit's habits, not the repo's: on only when the
  // repo already has the files they work on.
  if (!p.lessons) delete m.guardrails.trackers.lessons;
  if (!p.trackers.some((t) => /^docs\/PROJECT-HUB\.md$/i.test(t))) delete m.guardrails.trackers.handoffs;
  if (p.trackers.length) {
    m.guardrails.trackers.expects = p.trackers;
    const status = p.trackers.filter((t) => !RULE_FILES.test(t));
    if (status.length && m.guardrails["docs-sync-check"]) m.guardrails["docs-sync-check"].bootstrapDocs = status;
  }
  m.branches.working = p.branches.working;
  m.branches.release = p.branches.release;
  m.adopted = {
    on: today,
    govkitVersion: version,
    $comment: "Written by /govkit-init --adopt: govkit wrote only this file. Each guardrail the repo already covers is off, with the repo's own file as the reason. /govkit-init --upgrade offers govkit's other files, one at a time.",
  };
  return m;
}

/** Writes govkit.json, and nothing else. */
export function write(root = process.cwd(), opts = {}) {
  const p = plan(root);
  if (p.refused) throw new Error(p.refused);
  const m = manifestFor(p, opts);
  writeFileSync(join(root, "govkit.json"), `${JSON.stringify(m, null, 2)}\n`);
  return { plan: p, manifest: m };
}

function printPlan(p) {
  if (p.refused) {
    console.log(`\n  ✋ ${p.refused}\n`);
    return;
  }
  console.log(`\ngovkit adopt — what this repo already has (read-only)\n`);
  if (!p.found.length) console.log("  Nothing that does a govkit guardrail's job. A plain /govkit-init fits this repo better.\n");
  for (const f of p.found) {
    console.log(`  ✔ ${f.guardrail} — ${f.what}`);
    for (const x of f.matches) console.log(`      ${x.path}${x.why !== "file" && x.why !== "config" ? `: ${x.why}` : ""}`);
  }
  console.log(`\n  Status docs the trackers will point at: ${p.trackers.length ? p.trackers.join(", ") : "(none: govkit's defaults)"}`);
  console.log(`  Own status docs, to use instead of govkit's hub and roadmap: ${p.statusDocs.length ? p.statusDocs.join(", ") : "(none)"}`);
  console.log(`  Package manager: ${p.packageManager}`);
  console.log(`  Branches: working=${p.branches.working} release=${p.branches.release}`);
  if (p.sessionSteps) console.log("  .govkit/session.md: kept as it is (its trust step is unchanged).");
  if (p.docsKit) console.log("  docs-kit.json: docs-kit is in use; govkit only reads it.");
  console.log(
    "\n  `write` puts only govkit.json in the repo. Each guardrail above is turned off with the repo's own\n" +
      "  file as the reason. Pass --keep <guardrail> for a match that is wrong.\n",
  );
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [cmd, ...rest] = process.argv.slice(2);
  const list = (flag) => rest.flatMap((a, i) => (a === flag && rest[i + 1] ? [rest[i + 1]] : []));
  try {
    if (cmd === "plan") {
      const p = plan();
      if (rest.includes("--json")) console.log(JSON.stringify(p, null, 2));
      else printPlan(p);
    } else if (cmd === "write") {
      const { manifest } = write(process.cwd(), { keep: list("--keep"), skip: list("--skip") });
      const off = Object.entries(manifest.guardrails).filter(([k, g]) => !k.startsWith("$") && g.enabled === false);
      console.log(`\n  Wrote govkit.json (and nothing else). Turned off: ${off.map(([k]) => k).join(", ") || "none"}.`);
      console.log("  Next: /govkit-doctor, then /govkit-init --upgrade to see what govkit can add.\n");
    } else {
      console.error("usage: adopt.mjs plan [--json] | write [--keep <guardrail>]... [--skip <guardrail>]...");
      process.exit(2);
    }
  } catch (e) {
    console.error(`\n  ✗ ${e.message}\n`);
    process.exit(1);
  }
}
