// 0.23.0 (#67): the audit evidence pack for one release. Exceptions first; anything unread is an
// exception, never a pass; the Markdown is made from the JSON; the mapping cites only D-011's sources.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { githubEvidenceSource } from "../skills/govkit-init/templates/scripts/govkit-adapters.mjs";
import {
  GATE_HEADING,
  ITEMS,
  assessChange,
  collect,
  gitRelease,
  loadControls,
  parseGateComment,
  renderMarkdown,
  workItems,
} from "../skills/govkit-init/templates/scripts/govkit-evidence.mjs";
import { OWNED, TEMPLATES } from "../skills/govkit-init/upgrade.mjs";
import { git, makeRepoWith, tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();
const makeRepo = makeRepoWith(tmp);
const CONTROLS = join(TEMPLATES, "scripts/evidence-controls.json");

const detail = (over = {}) => ({ number: 7, title: "feat: x", url: "u", author: "ana", mergedBy: "ana", mergedAt: "t", base: "main", headSha: "h2", mergeCommitSha: "m", body: "Closes #3, part of #5", ...over });
const kinds = (r) => r.exceptions.map((e) => e.kind);

test("the release range: from the previous v* tag to this one, first parent only", () => {
  const { root } = makeRepo();
  const commit = (msg) => {
    writeFileSync(join(root, "f.txt"), msg);
    git(root, "add", "-A");
    git(root, "commit", "-qm", msg);
  };
  commit("one");
  git(root, "tag", "-a", "v1.0.0", "-m", "v1.0.0");
  commit("two");
  commit("three");
  git(root, "tag", "-a", "v1.1.0", "-m", "v1.1.0");
  commit("four");
  git(root, "tag", "-a", "v1.2.0", "-m", "v1.2.0");
  const r = gitRelease("v1.1.0", root);
  assert.equal(r.previousTag, "v1.0.0");
  assert.equal(r.version, "1.1.0");
  assert.deepEqual(r.commits.map((c) => c.subject), ["three", "two"]);
  assert.equal(r.sha, git(root, "rev-list", "-n", "1", "v1.1.0"));
  assert.throws(() => gitRelease("v9.9.9", root), /no tag v9\.9\.9/);
});

test("the release gate's comment: GREEN and RED read; the heading matches release-gate-kit's", () => {
  const body = (v) => [`## 🔐 Local Release Gate — ${v === "GREEN" ? "✅" : "❌"} ${v}`, "", "- **Commit:** `abc123` on `dev` (base `main`)", "- **When:** 2026-12-01T10:00:00Z", "- **Mode:** full", ""].join("\n");
  assert.deepEqual(parseGateComment(body("GREEN")), { verdict: "GREEN", commit: "abc123", when: "2026-12-01T10:00:00Z", mode: "full" });
  assert.equal(parseGateComment(body("RED")).verdict, "RED");
  assert.equal(parseGateComment("LGTM"), null);
  // A change to the gate's heading upstream must fail here, not silently drop the evidence.
  const gate = readFileSync(join(TEMPLATES, "scripts/release-gate.ts"), "utf-8");
  assert.ok(gate.includes('`## 🔐 Local Release Gate — ${ok ? "✅ GREEN" : "❌ RED"}`'));
  assert.ok(body("GREEN").startsWith(GATE_HEADING));
});

test("work items: closing keywords, and other #numbers named", () => {
  assert.deepEqual(workItems("Closes #3. Fixes: #9. Part of #5 (see #5)"), [
    { id: 3, closes: true },
    { id: 5, closes: false },
    { id: 9, closes: true },
  ]);
  assert.deepEqual(workItems("color#fff and a#1"), []);
});

test("one change: each exception kind, and a clean change with none", () => {
  const green = [{ name: "Validate and test", status: "completed", conclusion: "success" }, { name: "Doc-sync (gate)", status: "completed", conclusion: "success" }];
  const clean = assessChange({ detail: detail(), reviews: [{ login: "Ben", state: "APPROVED", commitId: "h2" }], runs: green, required: ["Validate and test"], comments: [], ai: null });
  assert.deepEqual(clean.exceptions, []);
  assert.deepEqual(clean.change.approvals, [{ by: "Ben", state: "APPROVED", commit: "h2", independent: true, onLastCommit: true }]);
  assert.deepEqual(clean.change.docSync, { mode: "gate", conclusion: "success" });
  assert.deepEqual(clean.change.workItems, [{ id: 3, closes: true }, { id: 5, closes: false }]);

  // The author's own approval (in another letter case) never counts.
  const self = assessChange({ detail: detail(), reviews: [{ login: "ANA", state: "APPROVED", commitId: "h2" }], runs: green, required: [], comments: [] });
  assert.deepEqual(kinds(self), ["no-independent-approval"]);
  // A reviewer's later CHANGES_REQUESTED replaces their approval.
  const withdrawn = assessChange({ detail: detail(), reviews: [{ login: "ben", state: "APPROVED", commitId: "h2" }, { login: "ben", state: "CHANGES_REQUESTED", commitId: "h2" }], runs: green, required: [], comments: [] });
  assert.deepEqual(kinds(withdrawn), ["no-independent-approval"]);

  const stale = assessChange({ detail: detail(), reviews: [{ login: "ben", state: "APPROVED", commitId: "h1" }], runs: green, required: [], comments: [] });
  assert.deepEqual(kinds(stale), ["approval-before-last-commit"]);

  const ok = [{ login: "ben", state: "APPROVED", commitId: "h2" }];
  const red = assessChange({ detail: detail(), reviews: ok, runs: [{ name: "Validate and test", conclusion: "failure" }, { name: "Doc-sync (gate)", conclusion: "failure" }], required: ["Validate and test", "DCO"], comments: [] });
  assert.deepEqual(kinds(red), ["required-check-not-green", "required-check-not-green", "doc-sync-gate-failed"]);
  assert.match(red.exceptions[1].text, /no result for the required check 'DCO'/);

  // No CI at all: a GREEN gate comment is the evidence; without one, an exception.
  const gate = `${GATE_HEADING} ✅ GREEN\n\n- **Commit:** \`h2\` on \`main\`\n`;
  assert.deepEqual(kinds(assessChange({ detail: detail(), reviews: ok, runs: [], required: [], comments: [{ body: gate }] })), []);
  assert.deepEqual(kinds(assessChange({ detail: detail(), reviews: ok, runs: [], required: [], comments: [] })), ["gate-red-or-missing"]);
  // Checks that couldn't be read prove nothing either way: no claim, and the adapter lists them as unknown.
  assert.deepEqual(kinds(assessChange({ detail: detail(), reviews: ok, runs: null, required: ["Validate and test"], comments: [] })), []);
});

function fakeSource({ prs, details, unknown }) {
  return {
    requiredChecks: async () => ({ protected: true, names: ["Validate and test"] }),
    commitPrs: async (sha) => {
      if (prs[sha] === undefined) {
        unknown.push(`pull requests of commit ${sha}`);
        return null;
      }
      return prs[sha];
    },
    prDetail: async (n) => details[n],
    prReviews: async () => [{ login: "ben", state: "APPROVED", commitId: "h2" }],
    checkRuns: async () => [{ name: "Validate and test", conclusion: "success" }],
    prComments: async () => [],
  };
}

test("the pack: a commit with no PR, and a read that failed, are both exceptions", async () => {
  const unknown = [];
  const release = { tag: "v2.0.0", version: "2.0.0", sha: "s", taggedAt: "t", previousTag: "v1.0.0", commits: [{ sha: "c1", subject: "feat" }, { sha: "c2", subject: "hotfix" }, { sha: "c3", subject: "?" }] };
  const source = fakeSource({ prs: { c1: [7], c2: [] }, details: { 7: detail() }, unknown });
  const controls = loadControls(CONTROLS).data;
  const pack = await collect({ release, source, branch: "main", ai: { c1: { marked: true, signal: "trailer", lines: null } }, controls, repo: "o/r", unknown });
  assert.equal(pack.schema, "govkit-evidence/1");
  assert.deepEqual(pack.changes.map((c) => [c.pr, c.commit, c.ai.marked]), [[7, "c1", true]]);
  assert.deepEqual(pack.directCommits.map((d) => d.sha), ["c2"]);
  assert.deepEqual(kinds(pack), ["no-pr", "unknown"]);
  assert.deepEqual(pack.unknown, ["pull requests of commit c3"]);
  assert.ok(pack.controls.length > 0 && pack.controls.every((c) => c.item in ITEMS));

  // The Markdown comes from the JSON text alone, exceptions first, with the JSON's sha256.
  const jsonText = `${JSON.stringify(pack, null, 2)}\n`;
  const md = renderMarkdown(jsonText);
  assert.ok(md.indexOf("## Exceptions (2)") < md.indexOf("## Changes"));
  assert.match(md, /Commit c2 reached main without a pull request\./);
  assert.match(md, /Couldn't read pull requests of commit c3\./);
  assert.ok(md.includes(createHash("sha256").update(jsonText).digest("hex")));
  assert.match(md, /may support/);
  assert.doesNotMatch(md, /complies|compliant/i);
});

test("the default mapping cites only the sources D-011 allows, with how each was checked", () => {
  const { data, error } = loadControls(CONTROLS);
  assert.equal(error, undefined);
  assert.deepEqual(Object.keys(data.frameworks).sort(), ["ffiec-dam", "ffiec-is", "ncua-748", "nist-csf-2.0"]);
  const text = JSON.stringify(data.controls);
  assert.doesNotMatch(text, /SOC ?2|ISO|PCI|CRI|CC8\.1/);
  for (const c of data.controls) {
    assert.ok(c.item in ITEMS, c.item);
    assert.ok(data.frameworks[c.framework], c.framework);
    assert.ok(["publisher", "secondary"].includes(c.checked));
    assert.ok(["supports", "weak"].includes(c.strength));
  }
  assert.match(loadControls(join(tmp("govkit-ev-"), "none.json")).error, /not found/);
});

test("the adapter: merged PRs only; protection and rulesets together; a failed read is null and reported", async () => {
  const pages = {
    "repos/o/r/commits/c1/pulls?per_page=100": [{ number: 4, merged_at: "t" }, { number: 5, merged_at: null }],
    "repos/o/r/branches/main": { protected: true, protection: { required_status_checks: { contexts: ["CI"] } } },
    "repos/o/r/rules/branches/main?per_page=100": [{ type: "required_status_checks", parameters: { required_status_checks: [{ context: "DCO" }] } }, { type: "deletion" }],
  };
  const api = async (path) => (path in pages ? { ok: true, status: 200, data: pages[path], next: null } : { ok: false, status: 404, data: null, next: null });
  const failed = [];
  const s = githubEvidenceSource({ api, repo: "o/r", onFail: (what) => failed.push(what) });
  assert.deepEqual(await s.commitPrs("c1"), [4]);
  assert.deepEqual(await s.requiredChecks("main"), { protected: true, names: ["CI", "DCO"] });
  assert.equal(await s.checkRuns("abcdef1234"), null);
  assert.equal(await s.commitPrs("c9"), null);
  assert.deepEqual(failed, ["checks on abcdef123", "pull requests of commit c9"]);
});

test("upgrade: the pack's files only with the module on, and govkit-ai.mjs with it even when agents is off", () => {
  const on = { guardrails: { "evidence-pack": { enabled: true }, agents: { enabled: false } } };
  const off = { guardrails: { "evidence-pack": { enabled: null } } };
  const entry = (p) => OWNED.find((e) => e.path === p);
  assert.ok(entry("scripts/govkit-evidence.mjs").when(on));
  assert.ok(!entry("scripts/govkit-evidence.mjs").when(off));
  assert.ok(entry("scripts/evidence-controls.json").when(on));
  assert.deepEqual(entry("scripts/govkit-evidence.mjs").requires, ["scripts/govkit-adapters.mjs", "scripts/govkit-ai.mjs"]);
  assert.ok(entry("scripts/govkit-ai.mjs").when(on));
  assert.ok(!entry("scripts/govkit-ai.mjs").when(off));
});
