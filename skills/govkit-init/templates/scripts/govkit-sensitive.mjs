#!/usr/bin/env node
/**
 * govkit-sensitive — stricter review for sensitive paths (govkit 0.21.0, #66).
 *
 * scripts/sensitive-paths.json lists rules:
 *
 *   { "rules": [
 *     { "id": "payments", "paths": ["src/billing/**"], "when": "ai", "reviewers": ["a-login", "org/team"], "severity": "gate" }
 *   ] }
 *
 *   paths      globs, as in source-doc-map.json: ** any path, * no slash
 *   when       "ai": only when a commit in the PR is AI-assisted (a Co-authored-by trailer that
 *              matches govkit.json guardrails.agents.markers.trailers); "any": always
 *   reviewers  logins or org/team. The rule passes when one of them approved the PR's last commit
 *              and is not the PR's author. Empty: any approval from someone other than the author.
 *   severity   "gate" fails the check; "warn" reports only
 *
 * Why not only CODEOWNERS: CODEOWNERS can't depend on "an agent wrote this".
 *
 * Usage (in CI; the workflow runs it from the base branch, so a PR can't loosen its own rules):
 *   node scripts/govkit-sensitive.mjs check --pr <number>
 * Needs GITHUB_TOKEN and GITHUB_REPOSITORY; GITHUB_API_URL when not api.github.com.
 * No map file: "no rules", and it passes.
 *
 * Node built-ins only; GitHub is reached through govkit-adapters.mjs (DEC-008).
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { makeGithubApi, prSource, settings } from "./govkit-adapters.mjs";
import { isAiMessage, markers } from "./govkit-ai.mjs";

export const MAP = "scripts/sensitive-paths.json";

/** ** = any path (with /), * = any run of non-slash characters. */
export function matchesGlob(filePath, pattern) {
  const re = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "\u0000")
    .replace(/\*/g, "[^/]*")
    .replace(/\u0000/g, ".*");
  return new RegExp(`^${re}$`).test(filePath);
}

/** The rules from the map's text, checked. Throws, in plain words, on a bad rule. */
export function parseRules(text) {
  const data = JSON.parse(text);
  if (!Array.isArray(data?.rules)) throw new Error(`${MAP}: "rules" must be a list`);
  return data.rules.map((r, i) => {
    const where = `${MAP} rule ${r?.id ?? i + 1}`;
    if (!Array.isArray(r?.paths) || !r.paths.length) throw new Error(`${where}: "paths" must be a list of globs`);
    if (!["ai", "any"].includes(r.when ?? "any")) throw new Error(`${where}: "when" must be "ai" or "any"`);
    if (!["gate", "warn"].includes(r.severity ?? "gate")) throw new Error(`${where}: "severity" must be "gate" or "warn"`);
    return { id: String(r.id ?? i + 1), paths: r.paths.map(String), when: r.when ?? "any", reviewers: (r.reviewers ?? []).map(String), severity: r.severity ?? "gate" };
  });
}

/**
 * Who approved the PR's last commit: each reviewer's latest decisive review (APPROVED,
 * CHANGES_REQUESTED, DISMISSED) counts; it must be APPROVED and on headSha. The author never counts.
 */
export function approvers(reviews, { author, headSha }) {
  const latest = new Map();
  for (const r of reviews) {
    if (!r.login || !["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(r.state)) continue;
    latest.set(r.login.toLowerCase(), r);
  }
  return [...latest.values()]
    .filter((r) => r.state === "APPROVED" && r.commitId === headSha && r.login.toLowerCase() !== String(author ?? "").toLowerCase())
    .map((r) => r.login);
}

/**
 * Each rule's result for one PR: { id, when, severity, files, applies, reviewers, approvedBy,
 * unknownTeams, result: "pass" | "fail" | "warn" | "not-applicable" }.
 * teamMember(org, slug, login) → true | false | null; null is reported, never counted as approval.
 */
export async function evaluate({ rules, files, commits, reviews, author, headSha, markerList, teamMember }) {
  const ai = commits.some((c) => isAiMessage(c.message, markerList));
  const approved = approvers(reviews, { author, headSha });
  const out = [];
  for (const rule of rules) {
    const hit = files.filter((f) => rule.paths.some((p) => matchesGlob(f, p)));
    const base = { id: rule.id, when: rule.when, severity: rule.severity, files: hit, reviewers: rule.reviewers, approvedBy: [], unknownTeams: [] };
    if (!hit.length || (rule.when === "ai" && !ai)) {
      out.push({ ...base, applies: false, result: "not-applicable" });
      continue;
    }
    let by = rule.reviewers.length ? [] : approved;
    for (const who of rule.reviewers) {
      if (!who.includes("/")) {
        by.push(...approved.filter((a) => a.toLowerCase() === who.toLowerCase()));
        continue;
      }
      const [org, slug] = who.split("/");
      for (const a of approved) {
        const m = await teamMember(org, slug, a);
        if (m === true) by.push(a);
        else if (m === null && !base.unknownTeams.includes(who)) base.unknownTeams.push(who);
      }
    }
    by = [...new Set(by)];
    out.push({ ...base, applies: true, approvedBy: by, result: by.length ? "pass" : rule.severity === "gate" ? "fail" : "warn" });
  }
  return { ai, approved, rules: out };
}

/** The report in plain words. */
export function describe(pr, res) {
  const lines = [`Sensitive paths, PR #${pr}: ${res.ai ? "AI-assisted commits found" : "no AI-assisted commits"}.`];
  for (const r of res.rules) {
    if (!r.applies) {
      lines.push(`  ·  ${r.id}: not applicable (${r.files.length ? "no AI-assisted commit" : "no matching file"})`);
      continue;
    }
    const icon = { pass: "✅", fail: "❌", warn: "⚠️ " }[r.result];
    const need = r.reviewers.length ? r.reviewers.join(", ") : "anyone but the author";
    lines.push(`  ${icon} ${r.id} (${r.severity}, when ${r.when}): ${r.files.length} file(s), e.g. ${r.files[0]}`);
    lines.push(`        needs an approval of the last commit from: ${need}; approved by: ${r.approvedBy.join(", ") || "nobody yet"}`);
    if (r.unknownTeams.length) lines.push(`        couldn't check team membership for ${r.unknownTeams.join(", ")}: this token can't read teams. List logins instead.`);
  }
  return lines.join("\n");
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const pr = Number(args[args.indexOf("--pr") + 1]);
  if (args[0] !== "check" || !Number.isInteger(pr) || pr <= 0) {
    console.error("usage: node scripts/govkit-sensitive.mjs check --pr <number>");
    process.exit(2);
  }
  if (!existsSync(MAP)) {
    console.log(`Sensitive paths: no rules (${MAP} is absent). Passing.`);
    process.exit(0);
  }
  let rules;
  let manifest = null;
  try {
    rules = parseRules(readFileSync(MAP, "utf-8"));
  } catch (e) {
    console.error(`❌ ${e.message}`);
    process.exit(1);
  }
  try {
    manifest = JSON.parse(readFileSync("govkit.json", "utf-8"));
  } catch {
    // no govkit.json: github host, default markers
  }
  const failed = [];
  const source = prSource(settings(manifest), {
    api: makeGithubApi({ token: process.env.GITHUB_TOKEN, base: process.env.GITHUB_API_URL || undefined }),
    repo: process.env.GITHUB_REPOSITORY,
    onFail: (what, res) => failed.push(`${what} (HTTP ${res?.status ?? "?"})`),
  });
  const info = await source.pr(pr);
  if (!info) {
    console.error(`❌ couldn't read PR #${pr}: ${failed.join("; ")}`);
    process.exitCode = 1;
  } else {
    const [files, commits, reviews] = await Promise.all([source.prFiles(pr), source.prCommits(pr), source.prReviews(pr)]);
    const res = await evaluate({ rules, files, commits, reviews, author: info.author, headSha: info.headSha, markerList: markers(manifest), teamMember: source.teamMember });
    console.log(describe(pr, res));
    // A list that couldn't be read may hide a matching file or a review: never pass on a partial read.
    const gates = rules.some((r) => r.severity === "gate");
    if (failed.length) console.log(`\n  ${gates ? "❌" : "⚠️ "} Couldn't read: ${failed.join("; ")}.${gates ? " The check can't be sure, so it fails. Re-run it." : ""}`);
    // exitCode, not exit(): exiting with fetch's sockets still open crashes Node on Windows.
    process.exitCode = res.rules.some((r) => r.result === "fail") || (failed.length && gates) ? 1 : 0;
  }
}
