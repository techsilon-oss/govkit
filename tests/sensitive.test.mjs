// 0.21.0 (#66, part 3): stricter review for sensitive paths. Rules in scripts/sensitive-paths.json;
// a rule passes when someone other than the author approved the PR's last commit; "when: ai" applies
// only to a PR with an AI-assisted commit; a failed read never passes a gate.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { githubPrSource, makeGithubApi } from "../skills/govkit-init/templates/scripts/govkit-adapters.mjs";
import { approvers, evaluate, matchesGlob, parseRules } from "../skills/govkit-init/templates/scripts/govkit-sensitive.mjs";
import { OWNED, TEMPLATES } from "../skills/govkit-init/upgrade.mjs";
import { makeRepoWith, tempDirs } from "./fixtures.mjs";

const run = promisify(execFile);
const tmp = tempDirs();
const makeRepo = makeRepoWith(tmp);
const put = (root, p, text) => {
  mkdirSync(dirname(join(root, p)), { recursive: true });
  writeFileSync(join(root, p), text);
};
const AI = "feat: x\n\nCo-Authored-By: Claude <noreply@anthropic.com>";
const HEAD = "h2";
const rules = parseRules(
  JSON.stringify({
    rules: [
      { id: "billing", paths: ["src/billing/**"], when: "ai", reviewers: ["Pay-Owner", "org/payments"], severity: "gate" },
      { id: "migrations", paths: ["db/migrations/*.sql"], when: "any", reviewers: [], severity: "gate" },
      { id: "workflows", paths: [".github/workflows/**"], when: "ai", severity: "warn" },
    ],
  }),
);
const base = { rules, author: "dev", headSha: HEAD, markerList: ["noreply@anthropic.com"], teamMember: async () => false };
const byId = (res, id) => res.rules.find((r) => r.id === id);

test("rules: globs as in source-doc-map; defaults; a bad rule is refused in plain words", () => {
  assert.ok(matchesGlob("src/billing/a/b.ts", "src/billing/**"));
  assert.ok(!matchesGlob("db/migrations/x/1.sql", "db/migrations/*.sql"));
  assert.equal(rules[2].reviewers.length, 0);
  assert.throws(() => parseRules('{"rules":[{"id":"x","paths":["a"],"when":"sometimes"}]}'), /rule x: "when" must be "ai" or "any"/);
  assert.throws(() => parseRules('{"rules":[{"id":"y","paths":[]}]}'), /rule y: "paths" must be a list/);
  assert.throws(() => parseRules("{}"), /"rules" must be a list/);
});

test("approvals: each reviewer's latest decision, on the last commit, never the author's", () => {
  const reviews = [
    { login: "a", state: "APPROVED", commitId: HEAD },
    { login: "a", state: "CHANGES_REQUESTED", commitId: HEAD }, // later: overrides
    { login: "b", state: "APPROVED", commitId: "h1" }, // an older commit
    { login: "Dev", state: "APPROVED", commitId: HEAD }, // the author, any case
    { login: "c", state: "APPROVED", commitId: HEAD },
    { login: "c", state: "COMMENTED", commitId: HEAD }, // a comment doesn't undo it
  ];
  assert.deepEqual(approvers(reviews, { author: "dev", headSha: HEAD }), ["c"]);
});

test("evaluate: when ai / any, named reviewers and teams, gate vs warn", async () => {
  const files = ["src/billing/charge.ts", "db/migrations/001.sql", ".github/workflows/ci.yml"];
  // No AI commit: only the "any" rule applies, and it has no approval yet.
  let res = await evaluate({ ...base, files, commits: [{ message: "fix: y" }], reviews: [] });
  assert.equal(res.ai, false);
  assert.deepEqual(res.rules.map((r) => r.result), ["not-applicable", "fail", "not-applicable"]);

  // AI commit, approval from someone not named: billing fails, the others pass.
  res = await evaluate({ ...base, files, commits: [{ message: AI }], reviews: [{ login: "x", state: "APPROVED", commitId: HEAD }] });
  assert.deepEqual(res.rules.map((r) => r.result), ["fail", "pass", "pass"]);

  // The named login, in another case, passes billing.
  res = await evaluate({ ...base, files, commits: [{ message: AI }], reviews: [{ login: "pay-owner", state: "APPROVED", commitId: HEAD }] });
  assert.deepEqual(byId(res, "billing").approvedBy, ["pay-owner"]);

  // A team member passes; a token that can't read teams is reported, never counted.
  res = await evaluate({ ...base, files, commits: [{ message: AI }], reviews: [{ login: "x", state: "APPROVED", commitId: HEAD }], teamMember: async (o, s, l) => o === "org" && s === "payments" && l === "x" });
  assert.equal(byId(res, "billing").result, "pass");
  res = await evaluate({ ...base, files, commits: [{ message: AI }], reviews: [{ login: "x", state: "APPROVED", commitId: HEAD }], teamMember: async () => null });
  assert.equal(byId(res, "billing").result, "fail");
  assert.deepEqual(byId(res, "billing").unknownTeams, ["org/payments"]);

  // A warn rule never fails.
  res = await evaluate({ ...base, files, commits: [{ message: AI }], reviews: [] });
  assert.equal(byId(res, "workflows").result, "warn");
});

/** A fake GitHub for one PR. `broken` makes a list endpoint answer 500. */
async function fakeGithub(state) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const send = (code, body) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const m = /^\/repos\/o\/r\/pulls\/7(\/(files|commits|reviews))?$/.exec(url.pathname);
    if (!m) return send(404, { message: "Not Found" });
    if (state.broken && state.broken === m[2]) return send(500, { message: "boom" });
    if (!m[2]) return send(200, { user: { login: "dev" }, head: { sha: HEAD }, base: { ref: "main" } });
    if (m[2] === "files") return send(200, state.files.map((f) => ({ filename: f })));
    if (m[2] === "commits") return send(200, state.commits.map((c, i) => ({ sha: `c${i}`, commit: { message: c } })));
    return send(200, state.reviews.map((r) => ({ user: { login: r[0] }, state: r[1], commit_id: r[2] })));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

const cli = async (root, url) => {
  try {
    const r = await run("node", [join(TEMPLATES, "scripts/govkit-sensitive.mjs"), "check", "--pr", "7"], {
      cwd: root,
      env: { ...process.env, GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "o/r", GITHUB_API_URL: url },
    });
    return { code: 0, out: r.stdout };
  } catch (e) {
    return { code: e.code, out: String(e.stdout) + String(e.stderr) };
  }
};

test("the check in CI: no rules passes; a gate fails until approved; a failed read never passes", async () => {
  const { root } = makeRepo();
  const state = { files: ["db/migrations/001.sql"], commits: [AI], reviews: [] };
  const { server, url } = await fakeGithub(state);
  try {
    let r = await cli(root, url);
    assert.equal(r.code, 0);
    assert.match(r.out, /no rules/);

    put(root, "scripts/sensitive-paths.json", readFileSync(join(TEMPLATES, "scripts/sensitive-paths.example.json"), "utf-8"));
    r = await cli(root, url);
    assert.equal(r.code, 1);
    assert.match(r.out, /❌ migrations \(gate, when any\): 1 file\(s\), e\.g\. db\/migrations\/001\.sql/);
    assert.match(r.out, /approved by: nobody yet/);

    state.reviews = [["dev", "APPROVED", HEAD]]; // the author: refused
    assert.equal((await cli(root, url)).code, 1);
    state.reviews.push(["reviewer", "APPROVED", HEAD]);
    r = await cli(root, url);
    assert.equal(r.code, 0);
    assert.match(r.out, /✅ migrations/);

    state.broken = "files"; // the files can't be read: the rule might apply, so the gate fails
    r = await cli(root, url);
    assert.equal(r.code, 1);
    assert.match(r.out, /Couldn't read: files of #7 \(HTTP 500\)\. The check can't be sure, so it fails/);
  } finally {
    server.close();
  }
});

test("the adapter reads renames as both paths; teams it can't read are null", async () => {
  const pages = {
    "/repos/o/r/pulls/1/files?per_page=100": [{ filename: "new.ts", previous_filename: "src/billing/old.ts" }],
    "/orgs/org/teams/t/memberships/x": null,
  };
  const fetchImpl = async (u) => {
    const path = u.replace("https://api.github.com", "");
    const body = pages[path];
    return { ok: body != null, status: body != null ? 200 : 404, headers: { get: () => null }, json: async () => body ?? { message: "Not Found" } };
  };
  const src = githubPrSource({ api: makeGithubApi({ fetchImpl }), repo: "o/r" });
  assert.deepEqual(await src.prFiles(1), ["new.ts", "src/billing/old.ts"]);
  assert.equal(await src.teamMember("org", "t", "x"), null);
});

test("owned only with agents.sensitivePaths on; the runner needs the adapters and govkit-ai.mjs", () => {
  const e = OWNED.find((x) => x.path === "scripts/govkit-sensitive.mjs");
  assert.deepEqual(e.requires, ["scripts/govkit-adapters.mjs", "scripts/govkit-ai.mjs"]);
  assert.equal(e.when({ guardrails: { agents: { enabled: true } } }), false);
  assert.equal(e.when({ guardrails: { agents: { enabled: true, sensitivePaths: true } } }), true);
  assert.ok(OWNED.find((x) => x.path === ".github/workflows/govkit-sensitive-paths.yml").when({ guardrails: { agents: { enabled: true, sensitivePaths: true } } }));
});
