// 0.24.0 (#67 part 2): tag and branch protection (E2, E3), sensitive-path results (E11), decisions
// (E13), and the release's own doctor on a copy of the tag (E14, E15), with the doctor's --json.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { githubEvidenceSource, refMatches } from "../skills/govkit-init/templates/scripts/govkit-adapters.mjs";
import {
  ITEMS,
  assessChange,
  collect,
  decisionsChanged,
  doctorAtTag,
  doctorExceptions,
  loadControls,
  renderMarkdown,
  settingsExceptions,
} from "../skills/govkit-init/templates/scripts/govkit-evidence.mjs";
import { evaluate, parseRules } from "../skills/govkit-init/templates/scripts/govkit-sensitive.mjs";
import { TEMPLATES } from "../skills/govkit-init/upgrade.mjs";
import { git, makeRepoWith, tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();
const makeRepo = makeRepoWith(tmp);
const CONTROLS = join(TEMPLATES, "scripts/evidence-controls.json");
const DOCTOR = join(TEMPLATES, "scripts/govkit-doctor.mjs");
const kinds = (r) => r.exceptions.map((e) => e.kind);

const detail = (over = {}) => ({ number: 7, title: "feat: x", url: "u", author: "ana", mergedBy: "ana", mergedAt: "t", base: "main", headSha: "h2", mergeCommitSha: "m", body: "", ...over });

test("decisions: a DEC added or changed in the hub between the tags; an unchanged one is left out", () => {
  const before = "# Hub\n\n## Key Decisions\n\n### DEC-001: Trunk flow\nOne.\n\n### DEC-002: Adapters\nTwo.\n\n## Status\nx\n";
  const after = "# Hub\n\n## Key Decisions\n\n### DEC-001: Trunk flow\nOne.\n\n### DEC-002: Adapters\nTwo, replaced by DEC-003.\n\n### DEC-003: Evidence\nThree.\n\n## Status\ny\n";
  assert.deepEqual(decisionsChanged(before, after), [
    { id: "DEC-002", title: "Adapters", change: "changed" },
    { id: "DEC-003", title: "Evidence", change: "added" },
  ]);
  assert.deepEqual(decisionsChanged(after, after), []);
  assert.deepEqual(decisionsChanged("", "### DEC-009 — Dash title\nx").map((d) => d.title), ["Dash title"]);
});

test("settings: unprotected tags and branch, and a branch without a PR rule, are exceptions; a protected setup has none", () => {
  const good = { protected: true, prRequired: true, enforced: true };
  assert.deepEqual(settingsExceptions({ tags: { state: "on", rules: [] }, branch: good, name: "main" }), []);
  assert.deepEqual(kinds({ exceptions: settingsExceptions({ tags: { state: "off", rules: [] }, branch: { protected: false }, name: "main" }) }), ["tag-not-protected", "branch-not-protected"]);
  assert.deepEqual(kinds({ exceptions: settingsExceptions({ tags: null, branch: { ...good, prRequired: false }, name: "main" }) }), ["pr-not-required"]);
  assert.deepEqual(kinds({ exceptions: settingsExceptions({ tags: null, branch: { ...good, enforced: false }, name: "main" }) }), ["protection-not-enforced"]);
  // Unknown (null) is never reported as off: it's left to the unknown list.
  assert.deepEqual(settingsExceptions({ tags: null, branch: { ...good, prRequired: null, enforced: null }, name: "main" }), []);
});

test("the adapter: tag rulesets that cover v* tags, branch protection with and without admin access, closed issues in range", async () => {
  assert.ok(refMatches(["refs/tags/v*"], "refs/tags/v1.0.0"));
  assert.ok(refMatches(["~ALL"], "refs/tags/v1.0.0"));
  assert.ok(!refMatches(["refs/tags/release-*"], "refs/tags/v1.0.0"));

  const pages = {
    "repos/o/r/rulesets?targets=tag&includes_parents=true&per_page=100": [
      { id: 1, name: "Protect release tags", target: "tag", enforcement: "active" },
      { id: 2, name: "Drafts", target: "tag", enforcement: "disabled" },
      { id: 3, name: "Other tags", target: "tag", enforcement: "active" },
    ],
    "repos/o/r/rulesets/1": { name: "Protect release tags", conditions: { ref_name: { include: ["refs/tags/v*"], exclude: [] } }, rules: [{ type: "update" }, { type: "deletion" }, { type: "creation" }], bypass_actors: [] },
    "repos/o/r/rulesets/3": { name: "Other tags", conditions: { ref_name: { include: ["refs/tags/nightly-*"], exclude: [] } }, rules: [{ type: "deletion" }], bypass_actors: [] },
    "repos/o/r/branches/main": { protected: true, protection: { required_status_checks: { contexts: ["CI"] } } },
    "repos/o/r/rules/branches/main?per_page=100": [{ type: "pull_request", parameters: { required_approving_review_count: 1 } }],
    "repos/o/r/branches/main/protection": { required_pull_request_reviews: { required_approving_review_count: 0 }, enforce_admins: { enabled: true }, allow_force_pushes: { enabled: false }, allow_deletions: { enabled: false } },
    "repos/o/r": { private: false },
    "repos/o/r/issues?state=closed&labels=needs-decision&since=2026-11-01T00%3A00%3A00Z&per_page=100": [
      { number: 40, title: "D-010", html_url: "u40", closed_at: "2026-11-10T00:00:00Z" },
      { number: 41, title: "a PR", pull_request: {}, closed_at: "2026-11-11T00:00:00Z" },
      { number: 42, title: "later", html_url: "u42", closed_at: "2026-12-20T00:00:00Z" },
    ],
  };
  const api = async (path) => (path in pages ? { ok: true, status: 200, data: pages[path], next: null } : { ok: false, status: 404, data: null, next: null });
  const failed = [];
  const s = githubEvidenceSource({ api, repo: "o/r", onFail: (what) => failed.push(what) });

  assert.deepEqual(await s.tagRules(), { state: "on", rules: [{ name: "Protect release tags", blocks: ["update", "deletion"], bypass: 0 }] });
  const b = await s.branchRules("main");
  assert.deepEqual(
    { ...b },
    { protected: true, names: ["CI"], prRequired: true, approvals: 1, adminsIncluded: true, forcePushBlocked: true, deletionBlocked: true, enforced: true, detailsRead: true },
  );
  assert.deepEqual(await s.closedIssues({ label: "needs-decision", since: "2026-11-01T00:00:00Z", until: "2026-12-01T00:00:00Z" }), [{ number: 40, title: "D-010", url: "u40", closedAt: "2026-11-10T00:00:00Z" }]);

  // Without admin access the classic details are unknown (null), never "off".
  delete pages["repos/o/r/branches/main/protection"];
  pages["repos/o/r/rules/branches/main?per_page=100"] = [];
  pages["repos/o/r"] = { private: true };
  const c = await s.branchRules("main");
  assert.equal(c.prRequired, null);
  assert.equal(c.adminsIncluded, null);
  assert.equal(c.enforced, null);
  assert.equal(c.detailsRead, false);

  // A tag ruleset list that can't be read is null and reported.
  delete pages["repos/o/r/rulesets?targets=tag&includes_parents=true&per_page=100"];
  assert.equal(await s.tagRules(), null);
  assert.ok(failed.includes("tag rulesets"));
});

test("sensitive paths: a gate rule with no approval is an exception; a warn rule is shown, not counted", async () => {
  const rules = parseRules(
    JSON.stringify({
      rules: [
        { id: "payments", paths: ["src/billing/**"], when: "ai", reviewers: ["bo"], severity: "gate" },
        { id: "ci", paths: [".github/**"], when: "any", reviewers: [], severity: "warn" },
        { id: "docs", paths: ["docs/**"], when: "any", reviewers: [], severity: "gate" },
      ],
    }),
  );
  const sens = await evaluate({
    rules,
    files: ["src/billing/a.ts", ".github/workflows/ci.yml"],
    commits: [{ sha: "x", message: "feat\n\nCo-Authored-By: Claude <noreply@anthropic.com>" }],
    reviews: [],
    author: "ana",
    headSha: "h2",
    markerList: ["noreply@anthropic.com"],
    teamMember: async () => null,
  });
  const r = assessChange({ detail: detail(), reviews: [{ login: "bo", state: "APPROVED", commitId: "h2" }], runs: [], required: [], comments: [{ body: "## 🔐 Local Release Gate — ✅ GREEN\n" }], ai: null, sensitive: sens });
  assert.deepEqual(kinds(r), ["sensitive-path-unreviewed"]);
  assert.match(r.exceptions[0].text, /PR 7 changed src\/billing\/a\.ts with AI help \(rule payments\) and its last commit had no approval from bo\./);
  assert.deepEqual(r.change.sensitivePaths.map((s) => [s.rule, s.result]), [["payments", "fail"], ["ci", "warn"]]);
  assert.equal(assessChange({ detail: detail(), reviews: [], runs: [], required: [], comments: [], ai: null }).change.sensitivePaths, null);
});

test("the doctor's result at the tag: a missing guardrail and an open token are exceptions; an error is unknown", () => {
  const d = { ok: ["trackers"], skipped: [], missing: [{ name: "ci", items: [".github/workflows/ci.yml"] }], undecided: [], agents: { enabled: true, tokens: [{ file: ".github/workflows/x.yml", line: 4, what: "secret GH_PAT looks like a personal access token", accepted: null }, { file: "a", line: 1, what: "b", accepted: "reviewed" }] } };
  const ex = doctorExceptions(d, "v1.0.0");
  assert.deepEqual(ex.map((e) => e.kind), ["guardrail-missing", "personal-token"]);
  assert.match(ex[1].text, /At v1\.0\.0, 1 place\(s\) use or write a personal token, e\.g\. \.github\/workflows\/x\.yml:4/);
  assert.deepEqual(doctorExceptions({ error: "x" }, "v1.0.0"), []);
});

test("the pack: settings, decisions, register and the doctor go in the JSON and the Markdown; items with no data map no controls", async () => {
  const unknown = [];
  const release = { tag: "v2.0.0", version: "2.0.0", sha: "s0000000000000", taggedAt: "2026-12-01T00:00:00Z", previousTag: "v1.0.0", previousTaggedAt: "2026-11-01T00:00:00Z", commits: [{ sha: "c1", subject: "feat" }] };
  const source = {
    commitPrs: async () => [7],
    prDetail: async () => detail(),
    prReviews: async () => [{ login: "bo", state: "APPROVED", commitId: "h2" }],
    checkRuns: async () => [{ name: "CI", conclusion: "success" }],
    prComments: async () => [],
    requiredChecks: async () => assert.fail("branchRules supplies the required checks"),
    branchRules: async () => ({ protected: true, names: ["CI"], prRequired: true, approvals: 1, adminsIncluded: null, forcePushBlocked: true, deletionBlocked: true, enforced: null, detailsRead: false }),
    tagRules: async () => ({ state: "off", rules: [] }),
    closedIssues: async ({ since, until }) => {
      assert.deepEqual([since, until], ["2026-11-01T00:00:00Z", "2026-12-01T00:00:00Z"]);
      return [{ number: 40, title: "D-010: where packs live", url: "u40", closedAt: "2026-11-10T00:00:00Z" }];
    },
  };
  const doctor = { schema: "govkit-doctor/1", govkitVersion: "0.24.0", ok: ["trackers", "ci"], skipped: [{ name: "versioning", reason: "DEC-004" }], missing: [], undecided: ["tracker"], agents: { enabled: true, instructionFile: { path: "CLAUDE.md", sha256: "a".repeat(64), importsAgentsMd: false }, deny: { declared: ["Bash(git push --force*)"], set: ["Bash(git push --force*)"] }, tokens: [] } };
  const controls = loadControls(CONTROLS).data;
  const pack = await collect({ release, source, branch: "main", controls, repo: "o/r", unknown, decisions: [{ id: "DEC-011", title: "Evidence", change: "added" }], registerLabel: "needs-decision", doctor });

  assert.deepEqual(kinds(pack), ["tag-not-protected"]);
  assert.equal(pack.settings.branchProtection.approvals, 1);
  assert.deepEqual(pack.settings.requiredChecks.names, ["CI"]);
  assert.deepEqual(pack.register.map((i) => i.number), [40]);
  assert.deepEqual(pack.guardrails.ok, ["trackers", "ci"]);
  assert.equal(pack.agents.instructionFile.path, "CLAUDE.md");
  const mapped = new Set(pack.controls.map((c) => c.item));
  for (const i of ["E2", "E3", "E13", "E14", "E15"]) assert.ok(mapped.has(i), i);
  assert.ok(!mapped.has("E11"), "no sensitive-path rules: E11 maps nothing");

  const md = renderMarkdown(`${JSON.stringify(pack, null, 2)}\n`);
  assert.match(md, /\*\*Release tags \(E2\):\*\* \*\*can be moved or deleted\*\*/);
  assert.match(md, /pull request required: yes · approvals required: 1 .* admins included: unknown .* enforced by the host: unknown/);
  assert.match(md, /- DEC-011 added: Evidence/);
  assert.match(md, /\[#40\]\(u40\) D-010: where packs live/);
  assert.match(md, /2 on, 1 skipped by decision, 0 missing, 1 not decided/);
  assert.match(md, /Agent limits declared: `Bash\(git push --force\*\)`; set in \.claude\/settings\.json: 1/);
  assert.ok(md.indexOf("## Exceptions") < md.indexOf("## Settings"));

  // A doctor that couldn't run is unknown, and an exception; E14 and E15 then map nothing.
  const p2 = await collect({ release, source, branch: "main", controls, repo: "o/r", unknown: [], doctor: { error: "the doctor at v2.0.0 can't report as JSON (it is older than govkit 0.24.0)" } });
  assert.ok(p2.exceptions.some((e) => e.kind === "unknown" && /older than govkit 0\.24\.0/.test(e.text)));
  assert.ok(!p2.controls.some((c) => c.item === "E14" || c.item === "E15"));
  assert.equal(p2.guardrails, null);
});

test("every item has a name, and the default mapping names a control for each new item", () => {
  const { data } = loadControls(CONTROLS);
  for (const i of ["E2", "E3", "E11", "E13", "E14", "E15"]) {
    assert.ok(ITEMS[i], i);
    assert.ok(data.controls.some((c) => c.item === i), i);
  }
});

test("doctor --json: the same lists as the report, and the tag's own doctor on a copy of the tag", () => {
  const { root } = makeRepo();
  const text = execFileSync(process.execPath, [DOCTOR], { cwd: root, encoding: "utf-8" });
  const j = JSON.parse(execFileSync(process.execPath, [DOCTOR, "--json"], { cwd: root, encoding: "utf-8" }));
  assert.equal(j.schema, "govkit-doctor/1");
  const summary = /(\d+) ok · (\d+) skipped by decision · (\d+) missing/.exec(text);
  assert.deepEqual([j.ok.length, j.skipped.length, j.missing.length], summary.slice(1, 4).map(Number));
  for (const name of j.ok) assert.match(text, new RegExp(`✅ ${name}\\b`));

  git(root, "tag", "-a", "v1.0.0", "-m", "v1.0.0");
  const atTag = doctorAtTag("v1.0.0", root);
  assert.equal(atTag.error, undefined, atTag.error);
  assert.deepEqual(atTag.ok, j.ok);
  assert.equal(git(root, "worktree", "list").split("\n").length, 1, "the temporary worktree is removed");
  assert.match(doctorAtTag("v9.9.9", root).error, /v9\.9\.9 has no govkit\.json/);
});
