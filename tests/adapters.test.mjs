// The host and tracker adapters (#64, DEC-008): the settings, the local reads, the report's source
// as a contract every adapter must meet, and the upgrade rule that a script never arrives without
// the adapters it imports. Recorded responses only: no network, no live account.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  SETTINGS,
  describeProblem,
  githubReportSource,
  isUnsupported,
  localHost,
  localTracker,
  reportSource,
  settings,
} from "../skills/govkit-init/templates/scripts/govkit-adapters.mjs";
import { apply, check } from "../skills/govkit-init/upgrade.mjs";
import { git, makeRepoWith, status, tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();
const makeRepo = makeRepoWith(tmp);

// ------------------------------------------------------------------ settings

test("no host or tracker in govkit.json means github, with no problems", () => {
  assert.deepEqual(settings({}), { problems: [], host: "github", tracker: "github" });
  assert.deepEqual(settings(null), { problems: [], host: "github", tracker: "github" });
  assert.deepEqual(settings({ host: null }), { problems: [], host: "github", tracker: "github" });
});

test("a planned adapter is 'not-built'; anything else is 'unknown'", () => {
  const s = settings({ host: "azure-devops", tracker: "jira" });
  assert.deepEqual(s.problems, [
    { setting: "host", value: "azure-devops", kind: "not-built" },
    { setting: "tracker", value: "jira", kind: "unknown" },
  ]);
  assert.match(describeProblem(s.problems[0]), /planned but not built yet/);
  assert.match(describeProblem(s.problems[1]), /not a known value \(github, azure-boards\)/);
});

test("every built adapter is also a known one", () => {
  for (const s of Object.values(SETTINGS)) for (const b of s.built) assert.ok(s.known.includes(b));
});

// ------------------------------------------------------------------ local reads

const fakeRun = (answers) => (args) => {
  const key = args.slice(0, 2).join(" ");
  return key in answers ? answers[key] : null;
};

test("github local host: default branch, last CI run, merged changes", () => {
  const host = localHost(settings({}), {
    run: fakeRun({
      "repo view": "main",
      "run list": JSON.stringify([{ conclusion: "success", headBranch: "main" }]),
      "pr list": JSON.stringify([{ number: 7, title: "feat: x", baseRefName: "main" }]),
    }),
  });
  assert.equal(host.defaultBranch(), "main");
  assert.deepEqual(host.lastCiRun(), { conclusion: "success", branch: "main" });
  assert.deepEqual(host.mergedSince("2026-01-01"), [{ number: 7, title: "feat: x", base: "main" }]);
  assert.equal(host.label("defaultBranch"), "GitHub default branch");
});

test("github local host: no runs is 'none', a running job is 'in progress', no gh is unknown (null)", () => {
  assert.equal(localHost(settings({}), { run: fakeRun({ "run list": "[]" }) }).lastCiRun(), "none");
  assert.deepEqual(
    localHost(settings({}), { run: fakeRun({ "run list": JSON.stringify([{ conclusion: "", headBranch: "dev" }]) }) }).lastCiRun(),
    { conclusion: "in progress", branch: "dev" },
  );
  const offline = localHost(settings({}), { run: () => null });
  assert.equal(offline.defaultBranch(), null);
  assert.equal(offline.lastCiRun(), null);
  assert.equal(offline.mergedSince("2026-01-01"), null);
  assert.equal(localHost(settings({}), { run: fakeRun({ "run list": "not json" }) }).lastCiRun(), null);
});

test("github local tracker counts open issues; unknown without gh", () => {
  assert.equal(localTracker(settings({}), { run: fakeRun({ "issue list": JSON.stringify([{ number: 1 }, { number: 2 }]) }) }).openCount(), 2);
  assert.equal(localTracker(settings({}), { run: () => null }).openCount(), null);
});

test("an adapter not built yet answers 'unsupported', never a guess, and never runs gh", () => {
  let ran = false;
  const run = () => {
    ran = true;
    return "main";
  };
  const cfg = settings({ host: "azure-devops", tracker: "azure-boards" });
  const host = localHost(cfg, { run });
  const tracker = localTracker(cfg, { run });
  for (const v of [host.defaultBranch(), host.lastCiRun(), host.mergedSince("2026-01-01"), tracker.openCount()]) assert.ok(isUnsupported(v));
  assert.equal(ran, false);
});

// ------------------------------------------------------------------ the report's source: the contract

/** The operations every report source must have, and what each must return. */
const REPORT_OPS = ["lastReportRun", "openItems", "itemsUpdatedSince", "mergedInto", "commits", "milestones", "item", "comments", "labelled", "postComment"];

/**
 * The contract every tracker adapter meets for the report. `make(onFail)` builds the adapter over a
 * recorded backend holding: one open issue #1 (labelled "now"), one open PR (to be left out), a
 * register #9 with body "REG", a merged PR into main, one commit, one milestone, a comment on #1,
 * a real report run started 2026-01-05 after a newer test run, and a post that succeeds.
 */
function reportContract(name, make) {
  test(`${name}: has every report operation`, () => {
    const src = make(() => {});
    for (const op of REPORT_OPS) assert.equal(typeof src[op], "function", op);
  });

  test(`${name}: returns work items in one shape, pull requests left out`, async () => {
    const src = make(() => {});
    const open = await src.openItems();
    assert.deepEqual(open.map((i) => i.number), [1]);
    for (const k of ["number", "title", "html_url", "labels", "state", "created_at"]) assert.ok(k in open[0], k);
    assert.deepEqual((await src.itemsUpdatedSince(new Date("2026-01-01"))).map((i) => i.number), [1]);
    assert.deepEqual((await src.labelled("now")).map((i) => i.number), [1]);
  });

  test(`${name}: the last real report run, skipping test runs`, async () => {
    assert.deepEqual(await make(() => {}).lastReportRun("govkit-daily-report.yml"), { started: "2026-01-05T07:00:00Z" });
  });

  test(`${name}: register, comments, merged changes, commits, milestones, post`, async () => {
    const src = make(() => {});
    assert.deepEqual(await src.item(9), { body: "REG", url: "https://x/9" });
    assert.equal((await src.comments(1))[0].body, "Completed: it works");
    assert.equal((await src.mergedInto("main", new Date("2026-01-01")))[0].merged_at, "2026-01-06T00:00:00Z");
    assert.equal((await src.commits("main", new Date("2026-01-01"))).length, 1);
    assert.equal((await src.milestones())[0].title, "M1");
    assert.deepEqual(await src.postComment(41, "hi"), { ok: true, status: 201, rateLimited: false });
  });

  test(`${name}: a failed read is reported through onFail and gives an empty list`, async () => {
    const fails = [];
    const src = make((what) => fails.push(what), { broken: true });
    assert.deepEqual(await src.openItems(), []);
    assert.equal(fails.length, 1);
    assert.ok((await src.item(9)).failed);
  });
}

/** A recorded GitHub backend: path prefix → response. */
function githubBackend({ broken = false } = {}) {
  const issue = { number: 1, title: "A", html_url: "https://x/1", labels: [{ name: "now" }], state: "open", created_at: "2026-01-02T00:00:00Z" };
  const pr = { ...issue, number: 2, pull_request: {} };
  const routes = {
    "actions/workflows/": {
      data: {
        workflow_runs: [
          { display_title: "Weekly status (test)", run_started_at: "2026-01-06T07:00:00Z" },
          { display_title: "Weekly status", run_started_at: "2026-01-05T07:00:00Z" },
        ],
      },
    },
    "issues?state=open": { data: [issue, pr] },
    "issues?state=all&labels": { data: [issue] },
    "issues?state=all": { data: [issue, pr] },
    "issues/9": { data: { body: "REG", html_url: "https://x/9" } },
    "issues/1/comments": { data: [{ body: "Completed: it works" }] },
    "issues/41/comments": { ok: true, status: 201, data: {} },
    pulls: { data: [{ number: 3, merged_at: "2026-01-06T00:00:00Z", updated_at: "2026-01-06T00:00:00Z" }] },
    commits: { data: [{ sha: "a" }] },
    milestones: { data: [{ title: "M1" }] },
  };
  return async (path) => {
    if (broken) return { ok: false, status: 500, data: null, next: null, rateLimited: false };
    const key = Object.keys(routes).find((k) => path.includes(k));
    const r = routes[key] ?? { data: [] };
    return { ok: r.ok ?? true, status: r.status ?? 200, data: r.data, next: null, rateLimited: false };
  };
}

reportContract("github report source", (onFail, opts) => githubReportSource({ api: githubBackend(opts), repo: "o/r", onFail }));

test("reportSource picks github by default and refuses a tracker not built yet, in plain words", () => {
  assert.equal(reportSource(settings({}), { api: githubBackend(), repo: "o/r" }).name, "github");
  assert.throws(() => reportSource(settings({ tracker: "azure-boards" }), {}), /planned but not built yet/);
  assert.throws(() => reportSource(settings({ tracker: "trello" }), {}), /not a known value/);
});

// ------------------------------------------------------------------ upgrading to the adapters

test("upgrade from 0.13.2: the adapters file is offered as missing, and the result runs as before", () => {
  const { root } = makeRepo("v0.13.2");
  const before = check(root);
  assert.equal(status(before, "scripts/govkit-adapters.mjs"), "missing");
  assert.equal(status(before, "scripts/docs-sync-check.mjs"), "outdated");
  apply(["scripts/govkit-adapters.mjs", "scripts/docs-sync-check.mjs"], root);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "upgrade");
  const after = check(root);
  assert.equal(status(after, "scripts/govkit-adapters.mjs"), "current");
  assert.equal(status(after, "scripts/docs-sync-check.mjs"), "current");
  // No edit to govkit.json was needed: no host, no tracker, and the script still runs.
  const m = JSON.parse(readFileSync(join(root, "govkit.json"), "utf-8"));
  assert.equal(m.host, undefined);
  assert.equal(m.tracker, undefined);
  const out = execFileSync("node", ["scripts/docs-sync-check.mjs"], { cwd: root, encoding: "utf-8" });
  assert.match(out, /Repo ground truth/);
  assert.match(out, /(GitHub default branch|default branch)/);
});

test("upgrade refuses a script without the adapters it imports", () => {
  const { root } = makeRepo("v0.13.2");
  assert.throws(() => apply(["scripts/docs-sync-check.mjs"], root), /needs scripts\/govkit-adapters\.mjs from the same release/);
  assert.equal(existsSync(join(root, "scripts/govkit-adapters.mjs")), false);
});

test("upgrade refuses when govkit.json paths separates a script from its adapters", () => {
  const { root } = makeRepo("v0.13.2");
  const m = JSON.parse(readFileSync(join(root, "govkit.json"), "utf-8"));
  m.paths = { ...(m.paths ?? {}), "scripts/govkit-adapters.mjs": "tools/govkit-adapters.mjs" };
  writeFileSync(join(root, "govkit.json"), `${JSON.stringify(m, null, 2)}\n`);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "paths");
  assert.throws(
    () => apply(["scripts/govkit-adapters.mjs", "scripts/docs-sync-check.mjs"], root),
    /imports govkit-adapters\.mjs, but govkit\.json paths puts scripts\/govkit-adapters\.mjs at tools\/govkit-adapters\.mjs/,
  );
});
