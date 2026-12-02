#!/usr/bin/env node
/**
 * govkit-ai — which commits an AI agent helped write (govkit 0.20.0, #66).
 *
 * A commit is "AI touched" when one of its Co-authored-by trailers matches a marker in govkit.json
 * guardrails.agents.markers.trailers (default: Claude Code's "noreply@anthropic.com"). git matches
 * the trailer key without regard to case, so "Co-Authored-By" counts. Read with
 * `git log --format=%(trailers:...)`: the message body is never parsed.
 *
 * What the trailer says, and what it doesn't: "an agent helped with this commit", not which lines.
 * A person can remove it, and other agents mark commits in other ways: the marker list is a
 * setting. Line-level records (Git AI notes) come in a later release.
 *
 * Usage:
 *   node scripts/govkit-ai.mjs <range>          e.g. main..HEAD, v1.2.0..v1.3.0
 *   node scripts/govkit-ai.mjs <range> --json   for the evidence pack
 *
 * Node built-ins and git only; git runs without a shell.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_TRAILERS = ["noreply@anthropic.com"];

/** The marker list from govkit.json, or the default. */
export function markers(manifest) {
  const list = manifest?.guardrails?.agents?.markers?.trailers;
  return Array.isArray(list) && list.length ? list.map(String) : DEFAULT_TRAILERS;
}

/**
 * Each commit in the range, oldest first: { sha, subject, ai, signal, agents }.
 * signal is "trailer" when a marker matched, else "none". agents: the matching trailer values.
 */
export function aiMarkers(range, list = DEFAULT_TRAILERS, cwd = process.cwd()) {
  const SEP = "\x1f";
  const END = "\x1e";
  const out = execFileSync(
    "git",
    ["log", "--reverse", `--format=%H${SEP}%s${SEP}%(trailers:key=Co-authored-by,valueonly,separator=%x1d)${END}`, range],
    { cwd, encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 },
  );
  const needles = list.map((m) => m.toLowerCase());
  return out
    .split(END)
    .map((r) => r.replace(/^\n/, ""))
    .filter((r) => r.trim())
    .map((r) => {
      const [sha, subject, trailers = ""] = r.split(SEP);
      const values = trailers.split("\x1d").map((v) => v.trim()).filter(Boolean);
      const hits = values.filter((v) => needles.some((n) => v.toLowerCase().includes(n)));
      return { sha, subject, ai: hits.length > 0, signal: hits.length ? "trailer" : "none", agents: hits };
    });
}

/**
 * The same test on a commit message, for a commit read from the host instead of git (the
 * sensitive-path check, 0.21.0). Trailer lines only: `Co-authored-by: value`, key in any case.
 */
export function isAiMessage(message, list = DEFAULT_TRAILERS) {
  const needles = list.map((m) => m.toLowerCase());
  return String(message ?? "")
    .split("\n")
    .map((l) => /^co-authored-by:\s*(.+)$/i.exec(l.trim())?.[1])
    .filter(Boolean)
    .some((v) => needles.some((n) => v.toLowerCase().includes(n)));
}

const isMain =process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const range = args.find((a) => !a.startsWith("--"));
  if (!range) {
    console.error("usage: node scripts/govkit-ai.mjs <range> [--json]");
    process.exit(2);
  }
  let manifest = null;
  try {
    manifest = JSON.parse(readFileSync("govkit.json", "utf-8"));
  } catch {
    // no govkit.json: the default markers
  }
  let commits;
  try {
    commits = aiMarkers(range, markers(manifest));
  } catch (e) {
    console.error(`govkit-ai: git log ${range} failed: ${String(e.stderr || e.message).trim()}`);
    process.exit(1);
  }
  if (args.includes("--json")) {
    console.log(JSON.stringify({ range, markers: markers(manifest), commits }, null, 2));
  } else {
    const ai = commits.filter((c) => c.ai).length;
    console.log(`\n${range}: ${commits.length} commit(s), ${ai} marked as AI-assisted (signal: Co-authored-by trailer)\n`);
    for (const c of commits) console.log(`  ${c.ai ? "🤖" : "  "} ${c.sha.slice(0, 9)} ${c.subject}`);
    console.log("");
  }
}
