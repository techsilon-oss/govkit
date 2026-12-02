#!/usr/bin/env node
/**
 * govkit-evidence — the audit evidence pack for one release (govkit 0.23.0, #67).
 *
 * For a release tag, one JSON file (the record) and one Markdown file made from it (for people)
 * that answer an auditor's change-management questions: what changed and through which pull
 * requests, who approved each one and whether that was someone other than the author, which
 * checks ran, whether the doc-sync gate and the local release gate passed, which work items each
 * change traces to, and which commits an AI agent helped write. Exceptions come first.
 *
 * The pack says which control each item **supports**, never that a control is met: the auditor
 * decides. The mapping is a data file (guardrails.evidence-pack.controls), so a team can use its
 * auditor's mapping instead of govkit's.
 *
 * Anything that couldn't be read is listed as unknown and as an exception, never as a pass.
 *
 * Usage:
 *   node scripts/govkit-evidence.mjs                    the latest v* tag
 *   node scripts/govkit-evidence.mjs --release v1.4.0
 *   node scripts/govkit-evidence.mjs --release v1.4.0 --check   print the exceptions; exit 1 if any
 *
 * Locally it reads GitHub with your gh login; in CI with GITHUB_TOKEN and GITHUB_REPOSITORY.
 * It writes files under guardrails.evidence-pack.dir (default evidence/, ignored by git) and
 * never posts, comments or changes a setting. Node built-ins and git; GitHub only through
 * govkit-adapters.mjs (DEC-008).
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evidenceSource, localGithubIdentity, makeGithubApi, settings } from "./govkit-adapters.mjs";
import { aiMarkers, markers, withNotes } from "./govkit-ai.mjs";

export const SCHEMA = "govkit-evidence/1";
export const DEFAULT_CONTROLS = "scripts/evidence-controls.json";
export const DEFAULT_DIR = "evidence";

/** The items a pack holds, by the design note's numbers (docs/design/audit-evidence-pack.md). */
export const ITEMS = {
  E1: "Release identity",
  E4: "A pull request for each change",
  E5: "Approval by someone other than the author",
  E6: "Checks at the merged commit",
  E7: "Doc-sync result",
  E8: "Local release gate, when CI couldn't run",
  E9: "Linked work items",
  E10: "AI-assisted commits",
  E12: "Commits that came through no pull request",
};

/** Limits every pack states in its header. */
export const LIMITS = [
  "Required checks are the branch's setting when the pack was made, not at each merge: the host keeps no history of that setting that govkit can read.",
  "The doc-sync override (COMPLIANCE_DOC_REVIEWED=true) leaves no record, so the pack can't show it was used.",
  "AI assistance is known from the Co-authored-by trailer, or from Git AI notes when the repo has them. A removed trailer can't be seen.",
  "This pack shows evidence that may support a control. Whether a control is met is the auditor's decision.",
];

// ------------------------------------------------------------------ git

const git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const gitOrNull = (args, cwd) => {
  try {
    return git(args, cwd);
  } catch {
    return null;
  }
};

/** The newest v* tag reachable from HEAD, or null. */
export const latestTag = (cwd) => gitOrNull(["describe", "--tags", "--abbrev=0", "--match", "v*", "HEAD"], cwd);

/**
 * E1 and the range: the tag, its commit and date, the previous v* tag, and the commits between
 * them on the first-parent line (one per merged change on a squash or merge-commit flow).
 */
export function gitRelease(tag, cwd = process.cwd()) {
  const sha = gitOrNull(["rev-list", "-n", "1", tag], cwd);
  if (!sha) throw new Error(`there is no tag ${tag}`);
  const previousTag = gitOrNull(["describe", "--tags", "--abbrev=0", "--match", "v*", `${tag}^`], cwd);
  const taggedAt = git(["for-each-ref", `refs/tags/${tag}`, "--format=%(creatordate:iso-strict)"], cwd) || null;
  const range = previousTag ? `${previousTag}..${tag}` : tag;
  const out = git(["log", "--first-parent", "--format=%H%x1f%s%x1f%cI", range], cwd);
  const commits = out
    ? out.split("\n").map((l) => {
        const [csha, subject, date] = l.split("\x1f");
        return { sha: csha, subject, date };
      })
    : [];
  return { tag, version: tag.replace(/^v/, ""), sha, taggedAt, previousTag, range, commits };
}

// ------------------------------------------------------------------ reading one change

export const GATE_HEADING = "## 🔐 Local Release Gate —";

/** The local release gate's PR comment (release-gate-kit's renderReport()), or null. */
export function parseGateComment(body) {
  const text = String(body ?? "");
  if (!text.startsWith(GATE_HEADING)) return null;
  const verdict = /^## 🔐 Local Release Gate — \S+ (GREEN|RED)/.exec(text)?.[1] ?? null;
  const commit = /^- \*\*Commit:\*\* `([0-9a-f]+)`/m.exec(text)?.[1] ?? null;
  const when = /^- \*\*When:\*\* (.+)$/m.exec(text)?.[1]?.trim() ?? null;
  const mode = /^- \*\*Mode:\*\* (\w+)/m.exec(text)?.[1] ?? null;
  return verdict ? { verdict, commit, when, mode } : null;
}

/** Work items a PR names: "Closes #12" (closes: true) and "Part of #12", "#12" anywhere else. */
export function workItems(body) {
  const text = String(body ?? "");
  const closes = new Set();
  for (const m of text.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)/gi)) closes.add(Number(m[1]));
  const named = new Set([...text.matchAll(/(?:^|[\s(])#(\d+)\b/g)].map((m) => Number(m[1])));
  return [...new Set([...closes, ...named])].sort((a, b) => a - b).map((id) => ({ id, closes: closes.has(id) }));
}

const same = (a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase();
const GREEN = new Set(["success", "neutral", "skipped"]);

/**
 * One change's evidence and its exceptions, from what the host returned. Pure: no reads.
 * reviews: oldest first. runs: null when they couldn't be read. required: null when unknown.
 */
export function assessChange({ detail, reviews, runs, required, comments, ai }) {
  const n = detail.number;
  const exceptions = [];
  const add = (kind, text) => exceptions.push({ kind, pr: n, text });

  // E5: each reviewer's latest decisive review counts; the author never counts.
  const latest = new Map();
  for (const r of reviews) if (["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(r.state)) latest.set(String(r.login).toLowerCase(), r);
  const approvals = [...latest.values()]
    .filter((r) => r.state === "APPROVED")
    .map((r) => ({ by: r.login, state: r.state, commit: r.commitId, independent: !same(r.login, detail.author), onLastCommit: r.commitId === detail.headSha }));
  const independent = approvals.filter((a) => a.independent);
  if (!independent.length) add("no-independent-approval", `PR ${n} was merged with no approval from someone other than its author.`);
  else if (!independent.some((a) => a.onLastCommit)) add("approval-before-last-commit", `PR ${n} was approved, then changed; the last commit had no approval.`);

  // E6, E7: the latest run of each check at the merged head.
  const byName = new Map();
  for (const r of runs ?? []) byName.set(r.name, r);
  const checks = [...byName.values()].map((r) => ({ name: r.name, conclusion: r.conclusion ?? r.status, required: required ? required.includes(r.name) : null }));
  if (runs && required) {
    for (const name of required) {
      const r = byName.get(name);
      if (!r) add("required-check-not-green", `PR ${n} was merged with no result for the required check '${name}'.`);
      else if (!GREEN.has(r.conclusion)) add("required-check-not-green", `PR ${n} was merged while the required check '${name}' was ${r.conclusion ?? r.status}.`);
    }
  }
  const ds = [...byName.values()].find((r) => /^Doc-sync \((gate|warn)\)$/.test(r.name));
  const docSync = ds ? { mode: /gate/.test(ds.name) ? "gate" : "warn", conclusion: ds.conclusion ?? ds.status } : null;
  if (docSync?.mode === "gate" && docSync.conclusion === "failure") add("doc-sync-gate-failed", `PR ${n} was merged while the doc-sync gate failed.`);

  // E8: the gate's comment; needed only when no check ran at all.
  const gates = comments.map((c) => parseGateComment(c.body)).filter(Boolean);
  const releaseGate = gates.length ? gates[gates.length - 1] : null;
  if (runs && runs.length === 0 && releaseGate?.verdict !== "GREEN") {
    add("gate-red-or-missing", `PR ${n} was merged with no CI result and no GREEN release-gate comment.`);
  }

  return {
    exceptions,
    change: {
      pr: n,
      title: detail.title,
      url: detail.url,
      author: detail.author,
      mergedBy: detail.mergedBy,
      mergedAt: detail.mergedAt,
      headSha: detail.headSha,
      approvals,
      checks,
      docSync,
      releaseGate,
      workItems: workItems(detail.body),
      ai,
    },
  };
}

// ------------------------------------------------------------------ the pack

/** The control mapping file, or null with the reason. */
export function loadControls(path) {
  try {
    const data = JSON.parse(readFileSync(path, "utf-8"));
    if (!Array.isArray(data.controls) || typeof data.frameworks !== "object") return { error: `${path} has no "frameworks" object and "controls" list` };
    return { data };
  } catch (e) {
    return { error: `${path}: ${e.code === "ENOENT" ? "not found" : e.message}` };
  }
}

/**
 * The pack for a release. `source` is the adapter (evidenceSource), `release` comes from
 * gitRelease, `ai` maps a commit SHA to its AI record. Reads through the adapter only.
 */
export async function collect({ release, source, branch, ai = {}, controls = null, repo = null, host = "github", unknown = [], generatedBy = null }) {
  const exceptions = [];
  const changes = [];
  const directCommits = [];
  const required = await source.requiredChecks(branch);
  const requiredNames = required ? required.names : null;
  const seen = new Set();

  for (const c of release.commits) {
    const prs = await source.commitPrs(c.sha);
    if (prs === null) continue; // listed under unknown by the adapter
    if (!prs.length) {
      directCommits.push({ sha: c.sha, subject: c.subject, date: c.date, ai: ai[c.sha] ?? null });
      exceptions.push({ kind: "no-pr", sha: c.sha, text: `Commit ${c.sha.slice(0, 7)} reached ${branch} without a pull request.` });
      continue;
    }
    for (const n of prs) {
      if (seen.has(n)) continue;
      seen.add(n);
      const detail = await source.prDetail(n);
      if (!detail) continue;
      const [reviews, runs, comments] = await Promise.all([source.prReviews(n), detail.headSha ? source.checkRuns(detail.headSha) : null, source.prComments(n)]);
      const res = assessChange({ detail, reviews, runs, required: requiredNames, comments, ai: ai[c.sha] ?? null });
      changes.push({ ...res.change, commit: c.sha });
      exceptions.push(...res.exceptions);
    }
  }
  for (const u of unknown) exceptions.push({ kind: "unknown", text: `Couldn't read ${u}.` });

  const items = Object.keys(ITEMS);
  return {
    schema: SCHEMA,
    kind: "release",
    repo,
    host,
    generated: { at: new Date().toISOString(), by: generatedBy },
    release: { version: release.version, tag: release.tag, sha: release.sha, taggedAt: release.taggedAt, previousTag: release.previousTag, branch },
    settings: { requiredChecks: required ? { ...required, readAt: new Date().toISOString() } : null },
    changes,
    directCommits,
    exceptions,
    unknown,
    limits: LIMITS,
    frameworks: controls?.frameworks ?? {},
    controls: (controls?.controls ?? []).filter((x) => items.includes(x.item)),
  };
}

// ------------------------------------------------------------------ Markdown, made from the JSON only

const cell = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

/** The Markdown for people. Made from the JSON text only, and ends with that text's sha256. */
export function renderMarkdown(jsonText) {
  const p = JSON.parse(jsonText);
  const r = p.release;
  const L = [];
  L.push(`# Evidence pack: ${p.repo ?? "this repo"} ${r.tag}`, "");
  L.push(`Release ${r.version}, tag \`${r.tag}\` on \`${r.sha.slice(0, 12)}\`, tagged ${r.taggedAt ?? "(unknown)"}. Previous release: ${r.previousTag ?? "none"}. Branch: \`${r.branch}\`.`);
  L.push(`Made ${p.generated.at}${p.generated.by ? ` by ${p.generated.by}` : ""}. Schema ${p.schema}.`, "");

  L.push(`## Exceptions (${p.exceptions.length})`, "");
  if (!p.exceptions.length) L.push("None found.");
  for (const e of p.exceptions) L.push(`- ${e.text}`);
  L.push("");

  L.push("## What this pack can't show", "");
  for (const l of p.limits) L.push(`- ${l}`);
  L.push("");

  const rc = p.settings.requiredChecks;
  L.push("## Changes", "");
  L.push(`Required checks on \`${r.branch}\` (read ${rc?.readAt ?? "—"}): ${rc ? (rc.names.length ? rc.names.map((x) => `'${x}'`).join(", ") : "none") : "unknown"}.`, "");
  if (!p.changes.length) L.push("No pull requests in this release.");
  else {
    L.push("| PR | Title | Author | Merged by | Independent approval | Checks | Doc-sync | Release gate | Work items | AI |");
    L.push("|---|---|---|---|---|---|---|---|---|---|");
    for (const c of p.changes) {
      const ind = c.approvals.filter((a) => a.independent);
      const appr = ind.length ? ind.map((a) => `${a.by}${a.onLastCommit ? "" : " (earlier commit)"}`).join(", ") : "**none**";
      const bad = c.checks.filter((k) => !["success", "neutral", "skipped"].includes(k.conclusion));
      const checks = c.checks.length ? (bad.length ? `${bad.length} of ${c.checks.length} not green` : `${c.checks.length} green`) : "none";
      const ai = c.ai ? (c.ai.marked ? `yes (${c.ai.signal}${c.ai.lines ? `, ${c.ai.lines.ai} AI lines` : ""})` : "no") : "—";
      const gate = c.releaseGate ? `${c.releaseGate.verdict} ${c.releaseGate.when ?? ""}`.trim() : "—";
      const wi = c.workItems.map((w) => `#${w.id}${w.closes ? " (closes)" : ""}`).join(", ") || "—";
      L.push(`| [#${c.pr}](${c.url}) | ${cell(c.title)} | ${cell(c.author)} | ${cell(c.mergedBy)} | ${cell(appr)} | ${checks} | ${c.docSync ? `${c.docSync.mode}: ${c.docSync.conclusion}` : "—"} | ${cell(gate)} | ${wi} | ${ai} |`);
    }
  }
  L.push("");
  if (p.directCommits.length) {
    L.push("## Commits without a pull request", "");
    for (const d of p.directCommits) L.push(`- \`${d.sha.slice(0, 12)}\` ${cell(d.subject)} (${d.date})`);
    L.push("");
  }

  L.push("## Controls this evidence may support", "");
  if (!p.controls.length) L.push("No control mapping was loaded.");
  else {
    L.push("| Evidence | Framework | Control | Topic (our words) | Checked against | Strength |");
    L.push("|---|---|---|---|---|---|");
    for (const c of p.controls) {
      const f = p.frameworks[c.framework];
      L.push(`| ${c.item} ${ITEMS[c.item] ?? ""} | ${cell(f ? `${f.name} (${f.version})` : c.framework)} | ${cell(c.id)} | ${cell(c.topic)} | ${cell(c.checked)} | ${cell(c.strength)} |`);
    }
    const sources = Object.values(p.frameworks).filter((f) => f.source);
    if (sources.length) {
      L.push("", "Sources:");
      for (const f of sources) L.push(`- ${f.name} (${f.version}): ${f.source}`);
    }
  }
  L.push("");
  if (p.unknown.length) {
    L.push("## Couldn't read", "");
    for (const u of p.unknown) L.push(`- ${u}`);
    L.push("");
  }
  L.push("---", "", `JSON record: sha256 \`${createHash("sha256").update(jsonText).digest("hex")}\``, "");
  return L.join("\n");
}

// ------------------------------------------------------------------ CLI

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--release");
  let manifest = null;
  try {
    manifest = JSON.parse(readFileSync("govkit.json", "utf-8"));
  } catch {
    // no govkit.json: github host, the defaults
  }
  const cfg = settings(manifest);
  const opts = manifest?.guardrails?.["evidence-pack"] ?? {};
  const tag = at >= 0 ? args[at + 1] : latestTag();
  let release;
  try {
    if (!tag) throw new Error("no v* tag found; name one with --release");
    release = gitRelease(tag);
  } catch (e) {
    console.error(`govkit-evidence: ${e.message}`);
    process.exit(2);
  }
  const local = process.env.GITHUB_TOKEN ? { token: process.env.GITHUB_TOKEN, repo: process.env.GITHUB_REPOSITORY } : localGithubIdentity();
  if (!local.token || !local.repo) {
    console.error("govkit-evidence: can't read GitHub. Log in with `gh auth login`, or set GITHUB_TOKEN and GITHUB_REPOSITORY.");
    process.exit(2);
  }
  const unknown = [];
  let source;
  try {
    source = evidenceSource(cfg, {
      api: makeGithubApi({ token: local.token, base: process.env.GITHUB_API_URL || undefined }),
      repo: local.repo,
      onFail: (what, res) => unknown.push(`${what} (HTTP ${res?.status ?? "?"}${res?.rateLimited ? ", rate limited" : ""})`),
    });
  } catch (e) {
    console.error(`govkit-evidence: ${e.message}`);
    process.exit(2);
  }

  const ai = {};
  try {
    for (const c of withNotes(aiMarkers(release.range, markers(manifest)))) {
      ai[c.sha] = { marked: c.ai, signal: c.signal, agents: c.agents, lines: c.note?.status === "ok" ? { ai: c.note.aiLines, human: c.note.humanLines } : null };
    }
  } catch (e) {
    unknown.push(`AI markers (${String(e.message).split("\n")[0]})`);
  }
  const controlsPath = typeof opts.controls === "string" && opts.controls ? opts.controls : DEFAULT_CONTROLS;
  const controls = loadControls(controlsPath);
  if (controls.error) unknown.push(`the control mapping (${controls.error})`);
  const branch = manifest?.branches?.release ?? "main";

  const pack = await collect({
    release,
    source,
    branch,
    ai,
    controls: controls.data ?? null,
    repo: local.repo,
    host: cfg.host,
    unknown,
    generatedBy: manifest?.govkitVersion ? `govkit ${manifest.govkitVersion}` : "govkit",
  });

  if (args.includes("--check")) {
    console.log(`\n${release.tag}: ${pack.changes.length} change(s), ${pack.exceptions.length} exception(s)\n`);
    for (const e of pack.exceptions) console.log(`  ⚠️  ${e.text}`);
    process.exitCode = pack.exceptions.length ? 1 : 0;
  } else {
    const dir = typeof opts.dir === "string" && opts.dir ? opts.dir : DEFAULT_DIR;
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const jsonText = `${JSON.stringify(pack, null, 2)}\n`;
    writeFileSync(join(dir, `${release.tag}.json`), jsonText);
    writeFileSync(join(dir, `${release.tag}.md`), renderMarkdown(jsonText));
    console.log(`\nEvidence pack for ${release.tag}: ${pack.changes.length} change(s), ${pack.exceptions.length} exception(s), ${pack.unknown.length} unread.`);
    console.log(`  ${join(dir, `${release.tag}.md`)}\n  ${join(dir, `${release.tag}.json`)}\n`);
  }
}
