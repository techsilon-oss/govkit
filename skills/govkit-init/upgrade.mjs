#!/usr/bin/env node
/**
 * govkit upgrade — bring the files govkit owns in a repo up to the installed plugin's version.
 *
 * WHY THIS EXISTS
 * ---------------
 * /govkit-init copies scripts, hooks and a workflow into a repo, then skips every file that
 * already exists. A plugin update reaches the skills and the session hook, but never those
 * copies — so a fix to an owned file (0.5.1's ground-truth fix, 0.5.2's Supabase guard) never
 * reached a repo that had already run init.
 *
 * WHY IT RUNS FROM THE PLUGIN
 * ---------------------------
 * The vendored scripts are the thing being upgraded; a vendored checker would be as old as what
 * it checks. This file runs from the plugin cache, like hooks/docs-freshness.mjs, so it is always
 * the installed version.
 *
 * HOW A FILE'S VERSION IS KNOWN
 * -----------------------------
 * By hash, against every past release's template (template-history.json, built by
 * tools/build-template-history.mjs). A match names the releases that shipped exactly those bytes —
 * a range when the file did not change between releases. No match means "edited locally", and
 * that includes a formatter's rewrite: it is the honest answer, and why the skill offers to
 * .prettierignore the owned files. Line endings and pre-push's per-repo branch line are
 * canonicalised first, so neither reads as an edit.
 *
 * Dependency-free: Node built-ins + git (for `diff` only).
 *
 * Usage (from the repo root):
 *   node <plugin>/skills/govkit-init/upgrade.mjs check [--json]   # read-only report
 *   node <plugin>/skills/govkit-init/upgrade.mjs diff <path>      # repo file vs current template
 *   node <plugin>/skills/govkit-init/upgrade.mjs save-diff <path> # keep that diff in .git/govkit/ (after a "no")
 *   node <plugin>/skills/govkit-init/upgrade.mjs apply <path>...  # replace the named files only; clean tree required
 *   node <plugin>/skills/govkit-init/upgrade.mjs record           # write govkit.json `files`, touch nothing else
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { commandsFor, contextLines } from "./package-manager.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const TEMPLATES = join(HERE, "templates");
const HISTORY = join(HERE, "template-history.json");
const PLUGIN_JSON = resolve(HERE, "..", "..", ".claude-plugin", "plugin.json");
const UPGRADING = resolve(HERE, "..", "..", "docs", "UPGRADING.md");

/**
 * The files govkit owns in a repo, with the guardrail each belongs to (null: always installed).
 * Not owned, never touched: the trackers, release-gate.config.json, source-doc-map.json,
 * supabase/projects.json, govkit.json — those are the project's own configuration.
 */
function reportOn(m) {
  const t = m?.guardrails?.tracker;
  return t?.enabled === true && t?.report?.enabled === true;
}

function sensitiveOn(m) {
  const a = m?.guardrails?.agents;
  return a?.enabled === true && a?.sensitivePaths === true;
}

function evidenceOn(m) {
  return m?.guardrails?.["evidence-pack"]?.enabled === true;
}

export const OWNED = [
  // The host and tracker adapters (0.14.0, #64). Always installed, like the doctor: the scripts
  // that import it (`requires`) can't run without it, so it is never skipped with a guardrail.
  { path: "scripts/govkit-adapters.mjs", template: "scripts/govkit-adapters.mjs", guardrail: null },
  {
    path: "scripts/docs-sync-check.mjs",
    template: "scripts/docs-sync-check.mjs",
    guardrail: "docs-sync-check",
    requires: ["scripts/govkit-adapters.mjs"],
  },
  // Renamed in 0.8.0 (#12). `renamedFrom` lets an upgrade recognise the old file by its release
  // hashes, write the new one and delete the old, and lets the history builder index old releases.
  {
    path: "scripts/govkit-docsync.mjs",
    template: "scripts/govkit-docsync.mjs",
    guardrail: "doc-sync",
    renamedFrom: { path: "scripts/sdlc-docs.mjs", template: "scripts/sdlc-docs.mjs" },
  },
  {
    path: ".github/workflows/govkit-docsync.yml",
    template: ".github/workflows/govkit-docsync.yml",
    guardrail: "doc-sync",
    renamedFrom: { path: ".github/workflows/sdlc-docs.yml", template: ".github/workflows/sdlc-docs.yml" },
  },
  { path: "scripts/govkit-doctor.mjs", template: "scripts/govkit-doctor.mjs", guardrail: null },
  // AI-agent governance (0.20.0, #66): which commits an agent helped write. When the agents
  // module is on (opt-in, like the tracker), or the evidence pack, which imports it (0.23.0).
  { path: "scripts/govkit-ai.mjs", template: "scripts/govkit-ai.mjs", guardrail: null, when: (m) => m?.guardrails?.agents?.enabled === true || evidenceOn(m) },
  // The audit evidence pack (0.23.0, #67): only when its module is on.
  {
    path: "scripts/govkit-evidence.mjs",
    template: "scripts/govkit-evidence.mjs",
    guardrail: "evidence-pack",
    when: evidenceOn,
    requires: ["scripts/govkit-adapters.mjs", "scripts/govkit-ai.mjs"],
  },
  { path: "scripts/evidence-controls.json", template: "scripts/evidence-controls.json", guardrail: "evidence-pack", when: evidenceOn },
  // Stricter review for sensitive paths (0.21.0, #66): only with agents.sensitivePaths on.
  {
    path: "scripts/govkit-sensitive.mjs",
    template: "scripts/govkit-sensitive.mjs",
    guardrail: "agents",
    when: sensitiveOn,
    requires: ["scripts/govkit-adapters.mjs", "scripts/govkit-ai.mjs"],
  },
  { path: ".github/workflows/govkit-sensitive-paths.yml", template: ".github/workflows/govkit-sensitive-paths.yml", guardrail: "agents", when: sensitiveOn },
  // govkit's default standard (0.17.0, #61). A house standard adds to it (govkit.json
  // standards.house); the repo doesn't edit this one, so --upgrade can keep it current.
  { path: "docs/STANDARDS.md", template: "docs/STANDARDS.md", guardrail: "trackers" },
  { path: "scripts/release-version.mjs", template: "scripts/release-version.mjs", guardrail: "versioning" },
  { path: "scripts/supabase.mjs", template: "scripts/supabase.mjs", guardrail: "supabase-account" },
  { path: ".githooks/pre-push", template: "githooks/pre-push", guardrail: "pre-push-hook", exec: true },
  { path: ".githooks/install-hooks.sh", template: "githooks/install-hooks.sh", guardrail: "pre-push-hook", exec: true },
  // The tracker's report: only when the report is on (the tracker alone writes no files).
  {
    path: "scripts/daily-report/report.mjs",
    template: "scripts/daily-report/report.mjs",
    guardrail: "tracker",
    when: reportOn,
    requires: ["scripts/govkit-adapters.mjs"],
  },
  { path: ".github/workflows/govkit-daily-report.yml", template: ".github/workflows/govkit-daily-report.yml", guardrail: "tracker", when: reportOn },
];

const RELEASE_GATE = "scripts/release-gate.ts";
const CLAUDE_MD = "CLAUDE.md";
const PACKAGE_JSON = "package.json";
const BOOTSTRAP = "govkit.json#bootstrapDocs";
/** The package.json script changes on their own: the 0.8.0 aliases removed (#29), when no runner rename is pending. */
export const PKG_SCRIPTS = "package.json#scripts";
const runnerRenamePending = (report) => report.files.some((f) => f.path === NEW_RUNNER && (f.status === "rename" || f.status === "rename-edited"));

/**
 * package.json is the one file govkit edits that it does not own. Only the doc-sync scripts change:
 * a value that runs the old runner gets the new path, and the three scripts init wrote are renamed
 * `docsync:*`. 0.8.0 to 0.15.x kept each old key as exactly the alias string below; 0.16.0 (#29)
 * removes an old key only while its value is still exactly that alias.
 */
const OLD_RUNNER = "scripts/sdlc-docs.mjs";
const NEW_RUNNER = "scripts/govkit-docsync.mjs";
const RUNNER_REF = /(^|[\s"'=])scripts\/sdlc-docs\.mjs(?=$|[\s"';&|)])/g;
export const SCRIPT_RENAMES = { "sdlc-docs:audit": "docsync:audit", "sdlc-docs:gate": "docsync:gate", "sdlc-docs:report": "docsync:report" };
export const aliasFor = (newKey) => `npm run ${newKey}`;

/** bootstrapDocs as templates up to 0.7.0 wrote it, and as 0.8.0 does (#26: CLAUDE.md holds rules, not status). */
const OLD_BOOTSTRAP = ["docs/PROJECT-HUB.md", "docs/PRIORITY-ROADMAP.md", "CLAUDE.md"];
const NEW_BOOTSTRAP = ["docs/PROJECT-HUB.md", "docs/PRIORITY-ROADMAP.md"];
const sameList = (a, b) => Array.isArray(a) && a.length === b.length && a.every((x, i) => x === b[i]);
const BLOCK = /<!-- govkit:start -->[\s\S]*?<!-- govkit:end -->/;
/** template-history.json key holding each release's CLAUDE.md block template, as text. */
export const BLOCK_HISTORY = "CLAUDE.md#block";
const PROTECTED = /^PROTECTED_BRANCHES=.*$/m;

// ------------------------------------------------------------------ hashing

/**
 * A line an owned template sets per repo, marked with a trailing `# govkit: per-repo (<what>)`
 * comment (the daily report's cron schedule and issues permission). Its value differs in every
 * repo, so the hash blanks it and an upgrade keeps the repo's own line; the comment is its key.
 */
const PER_REPO = /^(\s*).*?(\s*# govkit: per-repo\b.*)$/gm;

/** The repo's own per-repo lines, keyed by their marker comment. */
const perRepoLines = (text) => new Map([...(text ?? "").matchAll(PER_REPO)].map((m) => [m[2].trim(), m[0]]));

/** What the hash sees: LF line endings, pre-push's branch line and every per-repo line blanked. */
export const canonical = (text) =>
  text
    .replace(/\r\n/g, "\n")
    .replace(PROTECTED, 'PROTECTED_BRANCHES=""')
    .replace(PER_REPO, (_, indent, marker) => `${indent}<per-repo>${marker}`);

export const sha256 = (text) => createHash("sha256").update(canonical(text)).digest("hex");

// ------------------------------------------------------------------ inputs

const readText = (p) => (existsSync(p) ? readFileSync(p, "utf-8") : null);
const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, "utf-8"));
  } catch {
    return null;
  }
};

export const pluginVersion = () => readJson(PLUGIN_JSON)?.version ?? "unknown";

/** A govkit doc's URL pinned to a release; main when the version isn't plain X.Y.Z. */
export const guideUrl = (path, version) =>
  `https://github.com/techsilon-oss/govkit/blob/${/^\d+\.\d+\.\d+$/.test(String(version)) ? `v${version}` : "main"}/${path}`;
const history = () => readJson(HISTORY) ?? {};

/** Release labels in release order, as the history builder wrote them. */
const releaseOrder = (hist) => hist.$releases ?? [];

const range = (versions, order) => {
  const sorted = [...versions].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return sorted.length > 1 ? `${sorted[0]}–${sorted.at(-1)}` : (sorted[0] ?? "?");
};

/**
 * The first symlink on the way from the repo root to `rel` (a directory or the file itself),
 * dangling or not, or null. Owned files and the directories they sit in must be real: a repo that
 * committed scripts/docs-sync-check.mjs, or scripts/ itself, as a link to somewhere outside would
 * otherwise have an upgrade write through it. lstat, not exists: a dangling link reads as absent.
 */
export function symlinkOnPath(root, rel) {
  let cur = root;
  for (const part of rel.split(/[\\/]/).filter(Boolean)) {
    cur = join(cur, part);
    let st;
    try {
      st = lstatSync(cur);
    } catch {
      return null; // nothing further exists, so nothing further can be a link
    }
    if (st.isSymbolicLink()) return relative(root, cur).replace(/\\/g, "/");
  }
  return null;
}

/** The nearest existing ancestor of p, resolved through symlinks. */
function realAncestor(p) {
  let dir = p;
  while (!existsSync(dir)) {
    const up = dirname(dir);
    if (up === dir) return dir;
    dir = up;
  }
  return realpathSync(dir);
}

/**
 * Where an owned file actually is in this repo. govkit.json `paths` maps an owned path to another
 * location, for a repo that runs the files from elsewhere: govkit itself runs its templates in
 * place. Every reader resolves through here, so an override is never reported missing.
 *
 * A `paths` value is confined to the repo. apply writes where this points, so a govkit.json that
 * mapped an owned file to "../../.bashrc", an absolute path, or through a symlinked directory that
 * leaves the repo would make an upgrade write outside it. Any such value is refused, by name.
 */
export function located(manifest, path, root) {
  const value = manifest?.paths?.[path];
  if (value === undefined) return path;
  const refuse = (why) => {
    throw new Error(`govkit.json paths["${path}"] = ${JSON.stringify(value)} ${why}; refusing to use it`);
  };
  if (typeof value !== "string" || value.trim() === "") refuse("is not a relative path");
  if (isAbsolute(value) || /^[a-zA-Z]:/.test(value) || value.startsWith("\\")) refuse("is absolute");
  const inside = (base, target) => {
    const rel = relative(base, target);
    return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  };
  if (relative(resolve(root), resolve(root, value)) === "") refuse("is the repo root, not a file");
  if (!inside(resolve(root), resolve(root, value))) refuse("points outside the repo");
  // Through symlinks too: the nearest existing directory on the way is where the write really lands.
  const realRoot = realpathSync(root);
  const real = realAncestor(resolve(root, value));
  if (!inside(realRoot, real)) refuse("points outside the repo through a symlink");
  return value;
}

// ------------------------------------------------------------------ rendering

/**
 * The current template as this repo would have it. pre-push keeps the repo's own
 * PROTECTED_BRANCHES line (a repo may guard several branches), else uses branches.release.
 */
export function render(entry, root, manifest) {
  let text = readFileSync(join(TEMPLATES, entry.template), "utf-8").replace(/\r\n/g, "\n");
  const current = readText(join(root, located(manifest, entry.path, root)));
  if (entry.path === ".githooks/pre-push") {
    const existing = current?.match(PROTECTED)?.[0];
    const release = manifest?.branches?.release ?? "main";
    text = text.replace(PROTECTED, existing ?? `PROTECTED_BRANCHES="refs/heads/${release}"`);
  }
  // Per-repo lines: the repo's own value survives an upgrade; a new file gets the template's.
  const own = perRepoLines(current);
  text = text.replace(PER_REPO, (line, _indent, marker) => own.get(marker.trim()) ?? line);
  return text;
}

/**
 * Values for the CLAUDE.md block: govkit.json `project` when init recorded it, else read back
 * from the repo's own block (repos initialised before `project` existed).
 */
export function blockValues(block, manifest) {
  const p = manifest?.project ?? {};
  return {
    PROJECT_NAME: p.name ?? block?.match(/^# (.+?) — Engineering Guardrails$/m)?.[1] ?? "{{PROJECT_NAME}}",
    DEFAULT_BRANCH: manifest?.branches?.working ?? "dev",
    DEPLOY_TARGET:
      p.deployTarget ?? block?.match(/\*\*Still works without Actions:\*\* (.+?) deploys on push/)?.[1] ?? "your host",
    // 0.26.0 (#102): npm and govkit's own two docs unless govkit.json says otherwise.
    ...commandsFor(manifest),
    CONTEXT: contextLines(manifest),
  };
}

/** A block template (any release's) rendered with this repo's values. */
const renderTemplate = (template, values) =>
  template
    .replace(/\r\n/g, "\n")
    .replace(/\{\{(PROJECT_NAME|DEFAULT_BRANCH|DEPLOY_TARGET|RUN|ARGS|CONTEXT)\}\}/g, (_, k) => values[k])
    .trim();

export function renderBlock(block, manifest) {
  return renderTemplate(readFileSync(join(TEMPLATES, "CLAUDE.md"), "utf-8"), blockValues(block, manifest));
}

/**
 * Where the repo's block stands. The block is the user's to edit, so it is never replaced without
 * a yes; but an UNEDITED block from an older release is just old, and must be offered like any
 * outdated file, or a renamed skill's old name lives on in it. Each release's template is rendered
 * with this repo's values: a match is unedited.
 */
function blockStatus(block, manifest, hist, order) {
  if (block === null) return { status: "absent" };
  const have = block.trim();
  if (have === renderBlock(block, manifest)) return { status: "same" };
  const values = blockValues(block, manifest);
  const hit = (hist[BLOCK_HISTORY] ?? []).find((h) => renderTemplate(h.template, values) === have);
  return hit ? { status: "outdated", versions: hit.versions, matches: range(hit.versions, order) } : { status: "differs" };
}

// ------------------------------------------------------------------ check

const enabled = (manifest, guardrail, entry) =>
  (entry?.when ? entry.when(manifest) : true) &&
  (guardrail === null || manifest?.guardrails?.[guardrail]?.enabled !== false);

/** Classify every owned file. Read-only. */
export function check(root = process.cwd()) {
  const manifest = readJson(join(root, "govkit.json"));
  const hist = history();
  const order = releaseOrder(hist);
  const current = pluginVersion();
  const recorded = manifest?.files ?? {};
  const files = [];

  for (const entry of OWNED) {
    if (!enabled(manifest, entry.guardrail, entry)) {
      files.push({ path: entry.path, status: "skipped" });
      continue;
    }
    const at = located(manifest, entry.path, root);
    const link = symlinkOnPath(root, at);
    if (link) {
      files.push({ path: entry.path, at, status: "symlink", link });
      continue;
    }
    const text = readText(join(root, at));
    const old = entry.renamedFrom;
    const oldAt = old ? located(manifest, old.path, root) : null;
    if (text === null && old) {
      // Not at the new name: the repo may still have the file under its pre-rename name.
      const oldLink = symlinkOnPath(root, oldAt);
      if (oldLink) {
        files.push({ path: entry.path, at, from: old.path, status: "symlink", link: oldLink });
        continue;
      }
      const oldText = readText(join(root, oldAt));
      if (oldText !== null) {
        const hash = sha256(oldText);
        const versions = (hist[old.path] ?? []).find((h) => h.sha256 === hash)?.versions ?? [];
        files.push({
          path: entry.path,
          at,
          from: old.path,
          fromAt: oldAt,
          // An edited old file is never moved or deleted: the user decides what to keep.
          status: versions.length ? "rename" : "rename-edited",
          versions,
          matches: versions.length ? range(versions, order) : null,
          ...(versions.length ? {} : { loses: lostLines(oldText, render(entry, root, manifest)) }),
        });
        continue;
      }
    }
    if (text === null) {
      files.push({ path: entry.path, at, status: "missing" });
      continue;
    }
    const hash = sha256(text);
    const versions = (hist[entry.path] ?? []).find((h) => h.sha256 === hash)?.versions ?? [];
    let status;
    if (hash === sha256(render(entry, root, manifest))) status = "current";
    else if (versions.length) status = "outdated";
    else status = "edited";
    files.push({
      path: entry.path,
      at,
      status,
      versions,
      matches: versions.length ? range(versions, order) : null,
      editedSinceRecorded: status === "edited" && Boolean(recorded[entry.path]),
      ...(status === "edited" ? { loses: lostLines(text, render(entry, root, manifest)) } : {}),
      // Both names present: the new file is in, the old one was left behind (or edited and kept).
      oldStillPresent: old && readText(join(root, oldAt)) !== null ? old.path : null,
    });
  }

  // release-gate.ts belongs to release-gate-kit: compared by its recorded version, not bytes.
  const gateHave = manifest?.guardrails?.["release-gate"]?.vendoredVersion;
  const gateShip = readJson(join(TEMPLATES, "govkit.json"))?.guardrails?.["release-gate"]?.vendoredVersion;
  const releaseGate =
    !enabled(manifest, "release-gate") || !existsSync(join(root, RELEASE_GATE))
      ? { status: "n/a" }
      : { status: gateHave && gateHave === gateShip ? "current" : "outdated", have: gateHave ?? null, ship: gateShip };

  // The CLAUDE.md block: same, outdated (unedited, from an older release), or differs (edited).
  const block = readText(join(root, CLAUDE_MD))?.replace(/\r\n/g, "\n").match(BLOCK)?.[0] ?? null;
  const claudeBlock = blockStatus(block, manifest, hist, order);

  // The version every unedited owned file agrees on. Empty when files came from different
  // releases (hand-copied fixes), which is itself worth saying.
  // A current file counts for every release that shipped the same bytes, not only this one, so
  // a 0.5.0 repo whose other files are unchanged since 0.2.0 still reads as 0.5.0.
  const sets = files
    .filter((f) => f.status === "current" || f.status === "outdated" || f.status === "rename")
    .map((f) => (f.status === "current" ? [...new Set([...f.versions, current])] : f.versions));
  let agreed = null;
  if (sets.length) {
    const common = sets.reduce((acc, s) => acc.filter((v) => s.includes(v)));
    const latest = (vs) => [...vs].sort((a, b) => order.indexOf(a) - order.indexOf(b)).at(-1);
    agreed = common.includes(current) ? current : common.length ? latest(common) : "mixed";
  }

  const pkg = readJson(join(root, "package.json")) ?? {};
  // Every config file Prettier itself looks for, plus the package.json key and dependency.
  const prettierFiles = [
    ...["", ".json", ".json5", ".yaml", ".yml", ".toml", ".js", ".cjs", ".mjs", ".ts", ".cts", ".mts"].map(
      (e) => `.prettierrc${e}`,
    ),
    ...[".js", ".cjs", ".mjs", ".ts", ".cts", ".mts"].map((e) => `prettier.config${e}`),
  ];
  const prettier =
    prettierFiles.some((f) => existsSync(join(root, f))) ||
    Boolean(pkg.prettier || pkg.devDependencies?.prettier || pkg.dependencies?.prettier);
  const biome =
    ["biome.json", "biome.jsonc", ".biome.json", ".biome.jsonc"].some((f) => existsSync(join(root, f))) ||
    Boolean(pkg.devDependencies?.["@biomejs/biome"] || pkg.dependencies?.["@biomejs/biome"]);

  // bootstrapDocs is written explicitly by init, so a changed default never reaches existing repos.
  // Offer the new value only when the repo still has exactly the old template's; a list the user
  // chose is theirs.
  const sync = manifest?.guardrails?.["docs-sync-check"];
  let bootstrapDocs = { status: "n/a" };
  if (sync && sync.enabled !== false && Array.isArray(sync.bootstrapDocs)) {
    if (sameList(sync.bootstrapDocs, OLD_BOOTSTRAP)) bootstrapDocs = { status: "offer", have: OLD_BOOTSTRAP, want: NEW_BOOTSTRAP };
    else if (sameList(sync.bootstrapDocs, NEW_BOOTSTRAP)) bootstrapDocs = { status: "current" };
    else bootstrapDocs = { status: "custom", have: sync.bootstrapDocs };
  }

  return {
    pluginVersion: current,
    govkitVersion: { declared: manifest?.govkitVersion ?? null, derived: agreed },
    manifest: Boolean(manifest),
    files,
    releaseGate,
    claudeBlock,
    packageJson: packagePlan(root),
    bootstrapDocs,
    prettier,
    biome,
    review: manifest ? reviewList(root, manifest) : [],
    // From the recorded version; when govkit.json has none, from what the files say.
    upgradeSteps: upgradeSections(manifest?.govkitVersion ?? (agreed === "mixed" ? null : agreed), current),
  };
}

// ------------------------------------------------------------------ what the upgrade leaves to you (#60)

/** The names 0.8.0 renamed and 0.16.0 removed, as the doctor lists them. govkit's own: no project uses them. */
const OLD_NAMES = [
  [/\bsdlc-docs:(audit|gate|report)\b/, "sdlc-docs:* npm script (now docsync:*)"],
  [/scripts\/sdlc-docs\.mjs/, "scripts/sdlc-docs.mjs (now scripts/govkit-docsync.mjs)"],
  [/\bsdlc-docs\.yml\b/, "sdlc-docs.yml (now govkit-docsync.yml)"],
];
// Files the upgrade itself changes (owned files, package.json, govkit.json), history that should
// keep the old names, and govkit's own upgrade notes.
const NOT_REVIEWED = /^(CHANGELOG\.md|package\.json|govkit\.json|docs\/archive\/.*|docs\/UPGRADING\.md)$/;

/**
 * Tracked files that still name an old script or path, with file and line. Read-only: the upgrade
 * rewrites only the files it owns, so these are the ones to change by hand. Honours oldNames.ignore.
 */
export function reviewList(root, manifest = readJson(join(root, "govkit.json"))) {
  let tracked;
  try {
    tracked = git(root, ["ls-files", "-z"]).split("\0").filter(Boolean);
  } catch {
    return []; // not a git repo: nothing to scan reliably
  }
  const owned = new Set(OWNED.flatMap((e) => [located(manifest, e.path, root), e.renamedFrom ? located(manifest, e.renamedFrom.path, root) : null]));
  const globRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\0").replace(/\*/g, "[^/]*").replace(/\0/g, ".*")}$`);
  const ignore = (manifest?.oldNames?.ignore ?? []).map((e) => {
    const m = /^(.*):(\d+)$/.exec(e);
    return m ? { re: globRe(m[1]), line: Number(m[2]) } : { re: globRe(e), line: null };
  });
  const ignored = (file, line) => ignore.some((i) => i.re.test(file) && (i.line === null || i.line === line));
  const out = [];
  for (const file of tracked) {
    if (owned.has(file) || NOT_REVIEWED.test(file) || symlinkOnPath(root, file)) continue;
    const p = join(root, file);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue; // deleted in the working tree
    }
    if (!st.isFile() || st.size > 1_000_000) continue;
    const text = readFileSync(p, "utf-8");
    if (text.includes("\0")) continue; // binary
    text.split("\n").forEach((line, i) => {
      for (const [re, what] of OLD_NAMES) if (re.test(line) && !ignored(file, i + 1)) out.push({ file, line: i + 1, what });
    });
  }
  return out;
}

/**
 * For an edited owned file: the lines in the repo's copy that the template lacks, so the user sees
 * what saying yes would drop. Blank lines don't count. Empty means replacing loses nothing.
 */
export function lostLines(have, want) {
  const keep = new Set(want.replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()));
  return have
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((text, i) => ({ line: i + 1, text }))
    .filter((l) => l.text.trim() && !keep.has(l.text.trim()));
}

const parseVersion = (v) => (/^(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(v ?? "")) ?? []).slice(1, 4).map((n) => Number(n ?? 0));
const cmpVersion = (a, b) => {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};
/** GitHub's anchor for a heading: lower case, punctuation dropped, spaces to dashes. */
export const anchorOf = (heading) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .replace(/ /g, "-");

/**
 * The docs/UPGRADING.md sections between the repo's recorded version and the installed one: the
 * releases that need more than `--upgrade`. A section `## a.b → c.d` applies when the repo is below
 * c.d and the plugin is at or above it. Unknown or "mixed" versions give none: there is no range.
 */
export function upgradeSections(from, to, text = readText(UPGRADING)) {
  if (!text || !parseVersion(from).length || !parseVersion(to).length) return [];
  const out = [];
  for (const m of text.matchAll(/^## (\d+\.\d+) → (\d+\.\d+)\s*$/gm)) {
    const target = `${m[2]}.0`;
    if (cmpVersion(from, target) < 0 && cmpVersion(target, to) <= 0) {
      out.push({ heading: `${m[1]} → ${m[2]}`, anchor: anchorOf(`${m[1]} → ${m[2]}`) });
    }
  }
  return out.sort((a, b) => cmpVersion(a.heading.split(" → ")[1], b.heading.split(" → ")[1]));
}

// ------------------------------------------------------------------ package.json (the one exception)

/**
 * What the rename changes in package.json, as a plan: the edits, and the resulting text. Edited by
 * line so the file's own formatting survives, then proven by re-parsing: every key other than the
 * changed scripts must be identical. A file not shaped for that is "manual", never reformatted.
 */
export function packagePlan(root) {
  const text = readText(join(root, PACKAGE_JSON));
  if (text === null) return { status: "n/a" };
  const link = symlinkOnPath(root, PACKAGE_JSON);
  if (link) return { status: "manual", reason: `${link} is a symlink; govkit writes only regular files` };
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch {
    return { status: "manual", reason: "package.json does not parse" };
  }
  const scripts = pkg.scripts ?? {};
  const rewrite = (v) => v.replace(RUNNER_REF, (_, pre) => `${pre}${NEW_RUNNER}`);
  const runsOld = (v) => typeof v === "string" && new RegExp(RUNNER_REF.source).test(v);
  // Three kinds of change, each on one line: `to` rewrites the value; `rename` also renames the key;
  // `remove` drops the line. 0.16.0 (#29) ends the 0.8.0 aliases: an old key is renamed when it
  // still runs the old runner, removed when it is exactly the alias 0.8.0 wrote, and otherwise
  // kept and reported, because the user changed it.
  const changes = [];
  const kept = [];
  for (const [key, value] of Object.entries(scripts)) {
    const renamed = SCRIPT_RENAMES[key];
    if (renamed) {
      if (runsOld(value)) {
        if (scripts[renamed] === undefined) changes.push({ key, from: value, rename: renamed, to: rewrite(value) });
        else changes.push({ key, from: value, remove: true, alias: renamed });
      } else if (value === aliasFor(renamed) && scripts[renamed] !== undefined) {
        changes.push({ key, from: value, remove: true, alias: renamed });
      } else {
        kept.push({ key, value, reason: value === aliasFor(renamed) ? `"${renamed}" is not in package.json` : "changed in this repo" });
      }
    } else if (runsOld(value)) {
      changes.push({ key, from: value, to: rewrite(value) });
    }
  }
  if (!changes.length) return { status: "current", kept };

  let out = text.replace(/\r\n/g, "\n");
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const c of changes) {
    const re = new RegExp(`^(\\s*)${esc(JSON.stringify(c.key))}(\\s*:\\s*)${esc(JSON.stringify(c.from))}(,?)[ \\t]*$`, "m");
    const m = out.match(re);
    if (!m) return { status: "manual", reason: `cannot find "${c.key}" on a line of its own`, changes, kept };
    if (c.remove) {
      const start = m.index;
      let end = start + m[0].length;
      if (out[end] === "\n") end++;
      let head = out.slice(0, start);
      // The last entry has no comma: the entry before it loses its own.
      if (!m[3]) head = head.replace(/,(\s*)$/, "$1");
      out = head + out.slice(end);
    } else {
      const line = `${m[1]}${JSON.stringify(c.rename ?? c.key)}${m[2]}${JSON.stringify(c.to)}${m[3]}`;
      out = out.replace(re, () => line);
    }
  }
  // Proof: the scripts are exactly the intended ones, and nothing else in the file moved.
  const want = { ...scripts };
  for (const c of changes) {
    if (c.remove || c.rename) delete want[c.key];
    if (!c.remove) want[c.rename ?? c.key] = c.to;
  }
  let after;
  try {
    after = JSON.parse(out);
  } catch {
    return { status: "manual", reason: "the edited package.json would not parse", changes, kept };
  }
  const rest = (o) => stable({ ...o, scripts: undefined });
  if (stable(after.scripts) !== stable(want) || rest(after) !== rest(pkg)) {
    return { status: "manual", reason: "package.json is not shaped for a line edit", changes, kept };
  }
  return { status: "migrate", changes, kept, text: out };
}

/** JSON with keys sorted at every level: equality that ignores key order. */
export function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

// ------------------------------------------------------------------ write

/** The text of the JSON object that opens at `start` (a "{"), by brace depth, skipping strings. */
export function objectEnd(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++;
    } else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i + 1;
  }
  return -1;
}

/**
 * Edit only the keys upgrade owns — govkitVersion, files, release-gate's vendoredVersion — in
 * place, so the project's own formatting (blank lines, alignment) survives and the diff shows
 * the upgrade and nothing else. Returns null when the text is not shaped as expected.
 */
function patchManifestText(text, want, swaps = []) {
  let out = text.replace(/\r\n/g, "\n");
  const before = JSON.parse(out);
  // A renamed owned path, wherever it appears as a whole string (expects, expectsScripts, keys).
  for (const [from, to] of swaps) out = out.split(JSON.stringify(from)).join(JSON.stringify(to));
  // bootstrapDocs, only when it changes, so an untouched list keeps its own layout.
  const docs = want.guardrails?.["docs-sync-check"]?.bootstrapDocs;
  if (docs && stable(docs) !== stable(before.guardrails?.["docs-sync-check"]?.bootstrapDocs)) {
    const re = /("bootstrapDocs"\s*:\s*)\[[^\]]*\]/g;
    if ((out.match(re) ?? []).length !== 1) return null;
    out = out.replace(re, (_, k) => `${k}[${docs.map((d) => JSON.stringify(d)).join(", ")}]`);
  }
  const setString = (key, value) => {
    const re = new RegExp(`("${key}"\\s*:\\s*)"[^"]*"`, "g");
    if ((out.match(re) ?? []).length !== 1) return false;
    out = out.replace(re, `$1${JSON.stringify(value)}`);
    return true;
  };
  if (want.govkitVersion !== undefined && !setString("govkitVersion", want.govkitVersion)) return null;
  const gate = want.guardrails?.["release-gate"]?.vendoredVersion;
  if (gate !== undefined && !setString("vendoredVersion", gate)) return null;

  if (want.files) {
    const body = JSON.stringify(want.files, null, 2).replace(/\n/g, "\n  ");
    const at = out.search(/"files"\s*:\s*\{/);
    if (at >= 0) {
      const open = out.indexOf("{", at);
      const end = objectEnd(out, open);
      if (end < 0) return null;
      out = `${out.slice(0, open)}${body}${out.slice(end)}`;
    } else {
      const close = out.lastIndexOf("}");
      if (close < 0) return null;
      const head = out.slice(0, close).trimEnd();
      out = `${head},\n\n  "files": ${body}\n}\n`;
    }
  }
  try {
    return stable(JSON.parse(out)) === stable(want) ? out : null;
  } catch {
    return null;
  }
}

/**
 * Update govkit.json. In place when possible; otherwise through JSON.stringify (key order and
 * $comments survive, formatting does not). Returns true when it had to reformat, so the report
 * can say the diff holds more than the upgrade's own lines.
 */
function writeManifest(root, update, swaps = []) {
  // The same rule as for owned files: govkit writes only regular files inside the repo.
  const link = symlinkOnPath(root, "govkit.json");
  if (link) throw new Error(`${link} is a symlink; govkit writes only regular files inside the repo, so it will not write govkit.json through it`);
  const p = join(root, "govkit.json");
  const before = readText(p);
  const manifest = before ? JSON.parse(before) : {};
  update(manifest);
  const patched = before === null ? null : patchManifestText(before, manifest, swaps);
  if (patched !== null) {
    writeFileSync(p, patched);
    return false;
  }
  const full = `${JSON.stringify(manifest, null, 2)}\n`;
  writeFileSync(p, full);
  return before !== null && before.replace(/\r\n/g, "\n") !== full;
}

const git = (root, args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim();

/**
 * apply refuses on a dirty tree. Every upgrade should be one reviewable, revertable change: mixed
 * with other edits, `git diff` no longer shows what the upgrade did and `git checkout .` cannot
 * undo it alone. (check, diff and record still run.)
 */
function assertClean(root) {
  let dirty;
  try {
    dirty = git(root, ["status", "--porcelain"]);
  } catch {
    throw new Error("not a git repository; an upgrade must be a change git can show and revert");
  }
  if (dirty) {
    throw new Error(
      `the working tree has uncommitted changes:\n${dirty.split("\n").map((l) => `      ${l}`).join("\n")}\n\n` +
        "    Commit or stash them first. Every upgrade should be one reviewable, revertable change:\n" +
        "    mixed with other edits, git diff no longer shows what the upgrade did, and reverting it\n" +
        "    would take your work with it.",
    );
  }
}

/**
 * Record what govkit wrote: version + hash for each unedited owned file, and the version they all
 * agree on as govkitVersion. Edited files are not recorded — their bytes are not govkit's.
 * Touches only govkit.json, so init can run it on a freshly scaffolded (uncommitted) tree.
 */
export function record(root = process.cwd()) {
  const report = check(root);
  const reformatted = writeManifest(root, (m) => {
    m.files ??= {};
    for (const f of report.files) {
      if (f.status !== "current" && f.status !== "outdated") continue;
      m.files[f.path] = {
        version: f.status === "current" ? report.pluginVersion : f.matches,
        sha256: sha256(readFileSync(join(root, located(m, f.path, root)), "utf-8")),
      };
    }
    // "mixed" is a finding for the report, not a version: leave the declared value alone then.
    const derived = report.govkitVersion.derived;
    if (derived && derived !== "mixed") m.govkitVersion = derived;
  });
  return { ...check(root), manifestReformatted: reformatted };
}

/** Replace the named paths with the current template. Only those; nothing else is written. */
/** Rename a string wherever it is a whole JSON value or key: mirrors the text swap in patchManifestText. */
function renameEverywhere(v, from, to) {
  if (Array.isArray(v)) return v.map((x) => renameEverywhere(x, from, to));
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k === from ? to : k, renameEverywhere(x, from, to)]));
  }
  return v === from ? to : v;
}

export function apply(paths, root = process.cwd()) {
  const manifest = readJson(join(root, "govkit.json"));
  const report = check(root);
  const linkError = (link, p) =>
    new Error(
      `${link} is a symlink; govkit writes only regular files inside the repo, so it will not write ${p} through it. ` +
        "Replace the link with the file itself, then re-run.",
    );
  // Safety first, then cleanliness; nothing is written until both pass. Every target is confined
  // to the repo, so a refused path cannot leave half an upgrade, and none may be or pass through a
  // symlink, whether or not `paths` is set: govkit writes only regular files.
  for (const p of paths) {
    if (p === BOOTSTRAP) {
      if (report.bootstrapDocs.status !== "offer") throw new Error(`bootstrapDocs is ${report.bootstrapDocs.status}; nothing to offer`);
      continue;
    }
    if (p === PKG_SCRIPTS) {
      if (runnerRenamePending(report)) throw new Error(`the package.json scripts change with ${NEW_RUNNER}: apply that instead`);
      if (report.packageJson.status === "manual") throw new Error(`package.json: ${report.packageJson.reason}. Change the scripts by hand.`);
      if (report.packageJson.status !== "migrate") throw new Error("package.json scripts: nothing to change");
      const link = symlinkOnPath(root, PACKAGE_JSON);
      if (link) throw linkError(link, PACKAGE_JSON);
      continue;
    }
    const entry = OWNED.find((e) => e.path === p);
    const target = entry ? located(manifest, p, root) : p;
    const link = symlinkOnPath(root, target);
    if (link) throw linkError(link, p);
    const f = report.files.find((x) => x.path === p);
    if (f?.status === "rename-edited") {
      throw new Error(
        `${f.from} is edited (it matches no govkit release), so it is not moved or deleted. ` +
          `See what differs with: save-diff ${p}. Then move it yourself, or keep it.`,
      );
    }
    if (f?.status === "rename") {
      if (manifest?.paths?.[f.from] !== undefined && manifest?.paths?.[p] === undefined) {
        throw new Error(`govkit.json paths relocates ${f.from}; rename it by hand (add paths["${p}"]), then re-run`);
      }
      const oldLink = symlinkOnPath(root, f.fromAt);
      if (oldLink) throw linkError(oldLink, f.from);
      if (p === NEW_RUNNER && report.packageJson.status === "manual") {
        throw new Error(
          `package.json scripts run ${OLD_RUNNER}, but ${report.packageJson.reason}. ` +
            `Point them at ${NEW_RUNNER} by hand, then re-run.`,
        );
      }
    }
  }
  assertClean(root);
  assertRequires(paths, report, manifest, root);
  let reformatted = false;
  for (const path of paths) {
    if (path === PKG_SCRIPTS) {
      writeFileSync(join(root, PACKAGE_JSON), report.packageJson.text);
      // govkit.json names an old key only when someone listed it by hand: follow the rename, unless
      // the new name is already there.
      const text = readText(join(root, "govkit.json")) ?? "";
      const swaps = report.packageJson.changes
        .filter((c) => SCRIPT_RENAMES[c.key] && text.includes(JSON.stringify(c.key)) && !text.includes(JSON.stringify(SCRIPT_RENAMES[c.key])))
        .map((c) => [c.key, SCRIPT_RENAMES[c.key]]);
      if (swaps.length) {
        reformatted ||= writeManifest(
          root,
          (m) => Object.assign(m, swaps.reduce((acc, [a, b]) => renameEverywhere(acc, a, b), m)),
          swaps,
        );
      }
      continue;
    }
    if (path === BOOTSTRAP) {
      reformatted ||= writeManifest(root, (m) => {
        m.guardrails["docs-sync-check"].bootstrapDocs = [...NEW_BOOTSTRAP];
      });
      continue;
    }
    const f = report.files.find((x) => x.path === path);
    if (f?.status === "rename") {
      const entry = OWNED.find((e) => e.path === path);
      const target = join(root, located(manifest, path, root));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, render(entry, root, manifest));
      rmSync(join(root, f.fromAt));
      const swaps = [[f.from, path]];
      if (path === NEW_RUNNER && report.packageJson.status === "migrate") {
        writeFileSync(join(root, PACKAGE_JSON), report.packageJson.text);
        // expectsScripts follow the scripts that were renamed (a user's own key stays as it is).
        for (const c of report.packageJson.changes) if (SCRIPT_RENAMES[c.key]) swaps.push([c.key, SCRIPT_RENAMES[c.key]]);
      }
      reformatted ||= writeManifest(
        root,
        (m) => Object.assign(m, swaps.reduce((acc, [a, b]) => renameEverywhere(acc, a, b), m)),
        swaps,
      );
      continue;
    }
    if (path === CLAUDE_MD) {
      writeFileSync(join(root, CLAUDE_MD), withBlockReplaced(root, manifest));
      continue;
    }
    if (path === RELEASE_GATE) {
      writeFileSync(join(root, path), readFileSync(join(TEMPLATES, RELEASE_GATE), "utf-8"));
      const ship = readJson(join(TEMPLATES, "govkit.json"))?.guardrails?.["release-gate"]?.vendoredVersion;
      reformatted ||= writeManifest(root, (m) => {
        m.guardrails ??= {};
        m.guardrails["release-gate"] ??= {};
        m.guardrails["release-gate"].vendoredVersion = ship;
      });
      continue;
    }
    const entry = OWNED.find((e) => e.path === path);
    if (!entry) throw new Error(`${path} is not a file govkit owns; refusing to write it`);
    const where = located(manifest, path, root);
    const target = join(root, where);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, render(entry, root, manifest));
    if (entry.exec) {
      chmodSync(target, 0o755);
      // The working-tree bit is not what a clone gets: record it in the index too.
      try {
        execFileSync("git", ["update-index", "--chmod=+x", where], { cwd: root, stdio: "ignore" });
      } catch {
        // not yet tracked: `git add` picks up the mode from the file on POSIX; the skill reminds on Windows
      }
    }
  }
  const after = record(root);
  return { ...after, manifestReformatted: reformatted || after.manifestReformatted };
}

/**
 * A file that imports another owned file (`requires`) is written only when that file will be
 * current too, and only when both sit where the import looks for them. Otherwise a yes to one and a
 * no to the other would leave a script that fails on its first line.
 */
export function assertRequires(paths, report, manifest, root) {
  for (const p of paths) {
    const entry = OWNED.find((e) => e.path === p);
    for (const req of entry?.requires ?? []) {
      const f = report.files.find((x) => x.path === req);
      if (!paths.includes(req) && f?.status !== "current") {
        throw new Error(`${p} needs ${req} from the same release (it imports it). Upgrade both together: apply ${req} ${p}`);
      }
      const reqEntry = OWNED.find((e) => e.path === req);
      const want = relative(dirname(entry.template), reqEntry.template);
      const have = relative(dirname(located(manifest, p, root)), located(manifest, req, root));
      if (want.replace(/\\/g, "/") !== have.replace(/\\/g, "/")) {
        throw new Error(
          `${p} imports ${want.replace(/\\/g, "/")}, but govkit.json paths puts ${req} at ${located(manifest, req, root)}. ` +
            `Map both so ${req} sits at that place relative to ${p}, then re-run.`,
        );
      }
    }
  }
}

/** The whole CLAUDE.md with only the govkit block replaced, so a diff of it applies with git apply. */
function withBlockReplaced(root, manifest) {
  const text = readText(join(root, CLAUDE_MD))?.replace(/\r\n/g, "\n");
  const block = text?.match(BLOCK)?.[0];
  if (!block) throw new Error("CLAUDE.md has no govkit:start/end block to replace");
  return text.replace(BLOCK, renderBlock(block, manifest));
}

/** Unified diff (paths as in the repo, so `git apply` takes it): the repo's file vs what apply would write. */
export function diff(path, root = process.cwd()) {
  const manifest = readJson(join(root, "govkit.json"));
  let have;
  let want;
  let label = path; // the path git apply will patch
  let from = null; // a rename's old path: the diff then runs old file -> new file
  if (path === CLAUDE_MD) {
    have = readText(join(root, CLAUDE_MD)) ?? "";
    want = withBlockReplaced(root, manifest);
  } else if (path === RELEASE_GATE) {
    have = readText(join(root, path)) ?? "";
    want = readFileSync(join(TEMPLATES, RELEASE_GATE), "utf-8");
  } else if (path === PACKAGE_JSON) {
    have = readText(join(root, PACKAGE_JSON)) ?? "";
    const plan = packagePlan(root);
    want = plan.status === "migrate" ? plan.text : have;
  } else if (path === BOOTSTRAP) {
    label = "govkit.json";
    have = readText(join(root, label)) ?? "";
    const m = JSON.parse(have);
    if (m.guardrails?.["docs-sync-check"]) m.guardrails["docs-sync-check"].bootstrapDocs = [...NEW_BOOTSTRAP];
    want = patchManifestText(have, m) ?? `${JSON.stringify(m, null, 2)}\n`;
  } else {
    const entry = OWNED.find((e) => e.path === path);
    if (!entry) throw new Error(`${path} is not a file govkit owns`);
    label = located(manifest, path, root);
    want = render(entry, root, manifest);
    have = readText(join(root, label));
    if (have === null && entry.renamedFrom) {
      from = located(manifest, entry.renamedFrom.path, root);
      have = readText(join(root, from));
    }
    have ??= "";
  }
  const dir = mkdtempSync(join(tmpdir(), "govkit-diff-"));
  try {
    writeFileSync(join(dir, "repo"), have.replace(/\r\n/g, "\n"));
    writeFileSync(join(dir, "template"), want);
    try {
      execFileSync("git", ["diff", "--no-index", "--no-color", "repo", "template"], {
        cwd: dir,
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      return ""; // exit 0: identical
    } catch (e) {
      // exit 1: they differ, which is the answer. Name both sides as the repo path.
      if (e.status === 1) {
        return String(e.stdout)
          .replace(/^diff --git a\/repo b\/template$/m, `diff --git a/${from ?? label} b/${label}`)
          .replace(/^--- a\/repo$/m, `--- a/${from ?? label}`)
          .replace(/^\+\+\+ b\/template$/m, `+++ b/${label}`);
      }
      throw e;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * For a "no" on an edited file or the CLAUDE.md block: keep the diff in .git/govkit/ so the user
 * can take only the lines they want (`git apply --include`, or by hand). Inside .git, so it is
 * never committed and never dirties the tree. Returns the path, or null when nothing differs.
 */
export function saveDiff(path, root = process.cwd()) {
  const d = diff(path, root);
  if (!d) return null;
  const dir = join(git(root, ["rev-parse", "--absolute-git-dir"]), "govkit");
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `upgrade-${path.replace(/[\\/#]/g, "-").replace(/^\.+/, "")}.diff`);
  writeFileSync(out, d);
  return out;
}

// ------------------------------------------------------------------ CLI

function printReport(r) {
  console.log(`\ngovkit upgrade check — plugin ${r.pluginVersion}\n`);
  if (!r.manifest) {
    console.log("  ❌ No govkit.json. Run /govkit-init first.\n");
    return;
  }
  const icon = { current: "✅", outdated: "⬆️ ", edited: "✏️ ", missing: "❌", skipped: "⏭️ ", symlink: "⛔", rename: "🔀", "rename-edited": "✏️ " };
  for (const f of r.files) {
    let note = f.status;
    if (f.status === "outdated") note = `outdated — matches ${f.matches}`;
    if (f.status === "missing") note = "missing — new in this release, or deleted here; apply adds it";
    if (f.status === "symlink") note = `${f.link} is a symlink; not read or written (replace it with the file)`;
    if (f.status === "rename") note = `rename pending — ${f.from} (matches ${f.matches}) moves here`;
    if (f.status === "rename-edited") note = `${f.from} is edited (matches no release): not moved; save-diff, then decide`;
    if (f.oldStillPresent) note += ` — ${f.oldStillPresent} is still there; delete it once checked`;
    if (f.status === "edited") {
      note = f.editedSinceRecorded ? "edited since govkit wrote it" : "edited locally (matches no release)";
    }
    if (f.at && f.at !== f.path) note += ` (at ${f.at})`;
    console.log(`  ${icon[f.status]} ${f.path.padEnd(34)} ${note}`);
    if (f.loses) {
      if (!f.loses.length) console.log(`        replacing it loses nothing: every line of yours is in the new template`);
      else {
        console.log(`        replacing it loses ${f.loses.length} line(s) of yours that the template lacks:`);
        for (const l of f.loses.slice(0, 10)) console.log(`          ${f.from ? f.fromAt : f.at}:${l.line}  ${l.text.trim().slice(0, 100)}`);
        if (f.loses.length > 10) console.log(`          … and ${f.loses.length - 10} more: see \`upgrade.mjs diff ${f.path}\``);
      }
    }
  }
  if (r.releaseGate.status === "outdated") {
    console.log(`  ⬆️  ${RELEASE_GATE.padEnd(34)} vendored ${r.releaseGate.have ?? "?"}, plugin ships ${r.releaseGate.ship}`);
  }
  if (r.claudeBlock.status === "outdated") {
    console.log(`  ⬆️  ${"CLAUDE.md (govkit block)".padEnd(34)} outdated — matches ${r.claudeBlock.matches} (unedited)`);
  }
  if (r.claudeBlock.status === "differs") {
    console.log(`  ✏️  ${"CLAUDE.md (govkit block)".padEnd(34)} edited locally (matches no release; diff, default no)`);
  }
  if (r.packageJson?.status === "migrate") {
    console.log(`
  package.json — the one file govkit edits that it does not own; only these scripts change:`);
    for (const c of r.packageJson.changes) {
      if (c.remove) console.log(`    - "${c.key}": "${c.from}"  (the 0.8.0 alias; "${c.alias}" stays)`);
      else if (c.rename) console.log(`    ~ "${c.key}" -> "${c.rename}": "${c.to}"`);
      else console.log(`    ~ "${c.key}": "${c.from}"  ->  "${c.to}"`);
    }
  } else if (r.packageJson?.status === "manual") {
    console.log(`
  package.json scripts need a change (the ${OLD_RUNNER} rename, or the 0.8.0 aliases), but ${r.packageJson.reason}: change them by hand.`);
  }
  for (const k of r.packageJson?.kept ?? []) {
    console.log(`  ℹ️  package.json "${k.key}": "${k.value}" is kept (${k.reason}). It is an old name: rename or remove it yourself.`);
  }
  if (r.bootstrapDocs?.status === "offer") {
    console.log(`
  govkit.json bootstrapDocs is the old default; 0.8.0 drops CLAUDE.md (rules, not status): ${JSON.stringify(r.bootstrapDocs.want)}`);
  } else if (r.bootstrapDocs?.status === "custom") {
    console.log(`
  govkit.json bootstrapDocs was changed in this repo, so it is left as it is: ${JSON.stringify(r.bootstrapDocs.have)}`);
  }
  const { declared, derived } = r.govkitVersion;
  if (derived === "mixed") {
    console.log("\n  The owned files come from different releases (fixes copied by hand?). Upgrading them all aligns them.");
  } else if (derived && declared !== derived) {
    console.log(`\n  govkit.json says govkitVersion ${declared ?? "(none)"}; the files say ${derived}. \`record\` corrects it.`);
  }
  if (r.manifestReformatted) {
    console.log(
      "\n  govkit.json was also reformatted (2-space JSON) while recording this, so its diff shows\n" +
        "  more than the upgrade's own lines. Nothing in it changed meaning.",
    );
  }
  if (r.review?.length) {
    console.log(`\n  REVIEW — files the upgrade does not change that still name an old script or path. Fix them by hand:`);
    for (const o of r.review.slice(0, 30)) console.log(`    ${o.file}:${o.line}  ${o.what}`);
    if (r.review.length > 30) console.log(`    … and ${r.review.length - 30} more`);
    console.log(`    To keep one on purpose, add "path" or "path:line" to oldNames.ignore in govkit.json.`);
  }
  if (r.upgradeSteps?.length) {
    console.log(`\n  This upgrade crosses releases with their own steps. Read each before you apply:`);
    for (const s of r.upgradeSteps) console.log(`    ${s.heading}: ${guideUrl(`docs/UPGRADING.md#${s.anchor}`, r.pluginVersion)}`);
  }
  // A missing owned file is offered too: usually one a newer release added (docs/STANDARDS.md, 0.17.0).
  const outdated = r.files.filter((f) => ["outdated", "rename", "missing"].includes(f.status)).map((f) => f.path);
  if (r.claudeBlock.status === "outdated") outdated.push(CLAUDE_MD);
  if (r.packageJson?.status === "migrate" && !runnerRenamePending(r)) outdated.push(PKG_SCRIPTS);
  if (outdated.length) {
    console.log(`\n  Upgrade: /govkit-init --upgrade  (or: upgrade.mjs apply ${outdated.join(" ")})`);
    // The guide for the installed plugin's version: what this check compares against.
    console.log(`  How upgrading works: ${guideUrl("README.md#upgrading", r.pluginVersion)}`);
  }
  console.log("");
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [cmd, ...rest] = process.argv.slice(2);
  try {
    if (cmd === "check") {
      const r = check();
      if (rest.includes("--json")) console.log(JSON.stringify(r, null, 2));
      else printReport(r);
    } else if (cmd === "diff" && rest[0]) {
      const d = diff(rest[0]);
      console.log(d || `${rest[0]}: identical to the current template`);
    } else if (cmd === "save-diff" && rest[0]) {
      const out = saveDiff(rest[0]);
      console.log(out ? `Saved the diff for ${rest[0]} to ${out}` : `${rest[0]}: identical to the current template`);
    } else if (cmd === "apply" && rest.length) {
      printReport(apply(rest));
    } else if (cmd === "record") {
      printReport(record());
    } else {
      console.error("usage: upgrade.mjs check [--json] | diff <path> | save-diff <path> | apply <path>... | record");
      process.exit(2);
    }
  } catch (e) {
    console.error(`\n  ✗ ${e.message}\n`);
    process.exit(1);
  }
}
