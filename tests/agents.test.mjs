// 0.20.0 (#66, part A): the agents module. Its declared limits are checked against the committed
// .claude/settings.json; AI-assisted commits come from the Co-authored-by trailer; the doctor lists
// personal-token use (advisory) and a CLAUDE.md that doesn't import AGENTS.md.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { aiMarkers, markers } from "../skills/govkit-init/templates/scripts/govkit-ai.mjs";
import { OWNED, TEMPLATES, check } from "../skills/govkit-init/upgrade.mjs";
import { git, makeRepoWith, tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();
const makeRepo = makeRepoWith(tmp);
const put = (root, p, text) => {
  mkdirSync(dirname(join(root, p)), { recursive: true });
  writeFileSync(join(root, p), text);
};
const setAgents = (root, agents) => {
  const m = JSON.parse(readFileSync(join(root, "govkit.json"), "utf-8"));
  m.guardrails.agents = { ...m.guardrails.agents, ...agents };
  writeFileSync(join(root, "govkit.json"), `${JSON.stringify(m, null, 2)}\n`);
};
const doctor = (root, ...args) => {
  try {
    return { code: 0, out: execFileSync("node", [join(TEMPLATES, "scripts/govkit-doctor.mjs"), ...args], { cwd: root, encoding: "utf-8", stdio: "pipe" }) };
  } catch (e) {
    return { code: e.status, out: String(e.stdout) };
  }
};
const commit = (root, msg) => {
  git(root, "add", "-A");
  git(root, "commit", "-qm", msg);
};

test("not decided by default: a notice, never a failure; govkit-ai.mjs is owned only once it's on", () => {
  const { root } = makeRepo();
  const { out } = doctor(root);
  assert.match(out, /ℹ️ {2}agents — not decided \(opt-in\): run \/govkit-init agents/);
  assert.equal(check(root).files.find((f) => f.path === "scripts/govkit-ai.mjs").status, "skipped");
  const m = JSON.parse(readFileSync(join(root, "govkit.json"), "utf-8"));
  m.guardrails.agents.enabled = true;
  assert.ok(OWNED.find((e) => e.path === "scripts/govkit-ai.mjs").when(m));
});

test("a declared deny rule missing from .claude/settings.json fails --ci; present, it's ok", () => {
  const { root } = makeRepo();
  put(root, "scripts/govkit-ai.mjs", readFileSync(join(TEMPLATES, "scripts/govkit-ai.mjs"), "utf-8"));
  setAgents(root, { enabled: true, deny: ["Bash(git push --force*)"] });
  let r = doctor(root);
  assert.match(r.out, /❌ agents — declared on, but not installed:\n\s+missing \.claude\/settings\.json permissions\.deny entry "Bash\(git push --force\*\)"/);
  put(root, ".claude/settings.json", `${JSON.stringify({ permissions: { deny: ["Bash(git push --force*)"] } }, null, 2)}\n`);
  r = doctor(root);
  assert.match(r.out, /✅ agents/);
  // settings.local.json is personal: never read, so it can't satisfy the rule.
  put(root, ".claude/settings.json", "{}\n");
  put(root, ".claude/settings.local.json", `${JSON.stringify({ permissions: { deny: ["Bash(git push --force*)"] } })}\n`);
  assert.match(doctor(root).out, /missing \.claude\/settings\.json permissions\.deny entry/);
});

test("AI-assisted commits from the Co-authored-by trailer, any key case; the marker list is a setting", () => {
  const { root } = makeRepo();
  const base = git(root, "rev-parse", "HEAD");
  put(root, "a.txt", "1\n");
  commit(root, "feat: one\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>");
  put(root, "a.txt", "2\n");
  commit(root, "fix: two\n\nCo-authored-by: A Person <person@example.com>");
  put(root, "a.txt", "3\n");
  commit(root, "chore: three\n\nco-authored-by: Some Agent <agent@agents.example>");
  const list = aiMarkers(`${base}..HEAD`, markers(null), root);
  assert.deepEqual(list.map((c) => [c.subject, c.ai, c.signal]), [
    ["feat: one", true, "trailer"],
    ["fix: two", false, "none"],
    ["chore: three", false, "none"],
  ]);
  const more = aiMarkers(`${base}..HEAD`, markers({ guardrails: { agents: { markers: { trailers: ["noreply@anthropic.com", "agents.example"] } } } }), root);
  assert.deepEqual(more.map((c) => c.ai), [true, false, true]);
  const out = execFileSync("node", [join(TEMPLATES, "scripts/govkit-ai.mjs"), `${base}..HEAD`, "--json"], { cwd: root, encoding: "utf-8" });
  assert.equal(JSON.parse(out).commits.length, 3);
});

test("tokens: listed by file and line with the safer option, never printed, never --ci; accepted ones shown as decisions", () => {
  const { root } = makeRepo();
  put(root, "scripts/govkit-ai.mjs", readFileSync(join(TEMPLATES, "scripts/govkit-ai.mjs"), "utf-8"));
  setAgents(root, { enabled: true });
  const before = doctor(root, "--ci");
  const fake = `ghp_${"a".repeat(36)}`;
  put(root, ".github/workflows/release.yml", "on: push\njobs:\n  r:\n    steps:\n      - run: echo\n        env:\n          TOKEN: ${{ secrets.GH_PAT }}\n          OK: ${{ secrets.GITHUB_TOKEN }}\n          PATH_X: ${{ secrets.DEPLOY_PATH }}\n");
  put(root, ".github/workflows/ci.yml", "permissions:\n  contents: read\non: push\n");
  put(root, ".mcp.json", `{\n  "servers": {\n    "gh": { "env": { "GITHUB_PAT": "${fake}" } }\n  }\n}\n`);
  const r = doctor(root, "--ci");
  assert.match(r.out, /🔑 tokens — \d+ to look at/);
  assert.match(r.out, /\.github\/workflows\/release\.yml:1 {2}no top-level permissions: block/);
  assert.match(r.out, /\.github\/workflows\/release\.yml:7 {2}secret GH_PAT looks like a personal access token/);
  assert.doesNotMatch(r.out, /GITHUB_TOKEN looks like|DEPLOY_PATH/, "GITHUB_TOKEN is the safe one; PAT matches whole parts only");
  assert.doesNotMatch(r.out, /ci\.yml/, "a workflow with permissions: is fine");
  assert.match(r.out, /\.mcp\.json:3 {2}a token is written in the file\n\s+→ rotate it now/);
  assert.ok(!r.out.includes(fake), "a token's value is never printed");
  assert.equal(r.code, before.code, "token findings never change --ci");

  setAgents(root, { tokens: { accepted: [{ at: ".github/workflows/release.yml:7", reason: "until the App is set up" }] } });
  assert.match(doctor(root).out, /✓ \.github\/workflows\/release\.yml:7 {2}accepted: until the App is set up/);
});

test("AGENTS.md and CLAUDE.md without the import: a warning in every repo; with it, none", () => {
  const { root } = makeRepo();
  put(root, "AGENTS.md", "# Rules for agents\n");
  const before = doctor(root, "--ci");
  assert.match(before.out, /AGENTS\.md and CLAUDE\.md both exist, and CLAUDE\.md doesn't import AGENTS\.md/);
  put(root, "CLAUDE.md", `@AGENTS.md\n\n${readFileSync(join(root, "CLAUDE.md"), "utf-8")}`);
  const after = doctor(root, "--ci");
  assert.doesNotMatch(after.out, /doesn't import AGENTS\.md/);
  assert.equal(after.code, before.code);
});
