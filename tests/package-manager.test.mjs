// 0.26.0 (#102): a repo's package manager and its own status docs, both optional. The rule these
// tests hold: a repo that has govkit already, and adds neither setting, sees no change at all.

import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { manifestFor, plan } from "../skills/govkit-init/adopt.mjs";
import { commandsFor, detectPackageManager } from "../skills/govkit-init/package-manager.mjs";
import { TEMPLATES, check, renderBlock } from "../skills/govkit-init/upgrade.mjs";
import { atRelease, fill, git, makeRepoWith, tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();
const makeRepo = makeRepoWith(tmp);
const LAST = "v0.25.0"; // the last release before the settings existed

const project = (extra = {}) => ({ project: { name: "Acme", deployTarget: "Vercel", ...extra }, branches: { working: "dev" } });
const oldBlock = () => fill(atRelease(LAST, "CLAUDE.md"), "").replace(/\r\n/g, "\n").trim();

function repo(files) {
  const root = tmp("govkit-pm-");
  git(root, "init", "-q", "-b", "main");
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  git(root, "add", "-A");
  git(root, "commit", "-qm", "init");
  return root;
}

test("without the settings, the CLAUDE.md block is byte for byte the 0.25.0 one", () => {
  assert.equal(renderBlock(null, project()), oldBlock());
  assert.equal(renderBlock(null, project({ packageManager: "npm" })), oldBlock());
  assert.equal(renderBlock(null, project({ packageManager: "bun", statusDocs: [] })), oldBlock(), "an unknown value means npm");
  assert.equal(commandsFor({ project: { packageManager: "constructor" } }).RUN, "npm run");
});

test("a 0.25.0 repo that uses pnpm, with no setting, is offered nothing", () => {
  const { root } = makeRepo(LAST);
  writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
  const r = check(root);
  assert.equal(r.claudeBlock.status, "same");
  assert.deepEqual(r.files.filter((f) => !["current", "skipped"].includes(f.status)), []);
  assert.equal(r.releaseGate.status, "current");
});

test("adding packageManager: pnpm offers the block as outdated, not as edited", () => {
  const { root } = makeRepo(LAST);
  const at = join(root, "govkit.json");
  const m = JSON.parse(readFileSync(at, "utf-8"));
  m.project.packageManager = "pnpm";
  writeFileSync(at, JSON.stringify(m, null, 2));
  assert.equal(check(root).claudeBlock.status, "outdated");
  const block = renderBlock(null, m);
  assert.match(block, /pnpm run release-gate --pr <num>/);
  assert.doesNotMatch(block, /npm run release-gate --? ?-- |(^|[^p])npm run/m);
  assert.doesNotMatch(block, /\{\{/);
});

test("own status docs replace the hub and the roadmap in the block", () => {
  const block = renderBlock(null, project({ statusDocs: ["tasks/STATUS.md"] }));
  assert.match(block, /live in \[`tasks\/STATUS\.md`\]\(tasks\/STATUS\.md\)\./);
  assert.doesNotMatch(block, /PROJECT-HUB|PRIORITY-ROADMAP/);
});

test("the package manager is read from packageManager, then the lockfile", () => {
  const of = (files) => detectPackageManager(repo(files));
  const pkg = (packageManager) => JSON.stringify({ name: "x", packageManager });
  assert.equal(of({ "package.json": pkg("pnpm@9.15.9") }), "pnpm");
  assert.equal(of({ "package.json": pkg("npm@11.0.0"), "pnpm-lock.yaml": "" }), "npm");
  assert.equal(of({ "package.json": pkg(), "pnpm-lock.yaml": "" }), "pnpm");
  assert.equal(of({ "pnpm-lock.yaml": "", "package-lock.json": "{}" }), "npm");
  assert.equal(of({ "package.json": "not json" }), "npm");
});

test("adopt records pnpm and the repo's own status docs, and expects no hub or roadmap", () => {
  const p = plan(repo({ "package.json": '{"name":"x","packageManager":"pnpm@9.15.9"}', "CLAUDE.md": "# x\n", "tasks/NEXT_PRIORITIES.md": "# Next\n" }));
  assert.deepEqual(p.statusDocs, ["tasks/NEXT_PRIORITIES.md"]);
  const m = manifestFor(p);
  assert.equal(m.project.packageManager, "pnpm");
  assert.deepEqual(m.project.statusDocs, ["tasks/NEXT_PRIORITIES.md"]);
  assert.deepEqual(m.guardrails.trackers.expects, ["CLAUDE.md", "tasks/NEXT_PRIORITIES.md"]);
});

test("a repo that keeps govkit's hub has no status docs of its own to use instead", () => {
  assert.deepEqual(plan(repo({ "docs/PROJECT-HUB.md": "# Hub\n", "docs/ROADMAP.md": "# Roadmap\n" })).statusDocs, []);
});

test("a default branch of dev is the working branch when main exists, and the release branch when not", () => {
  const withDefault = (root, name) => {
    git(root, "update-ref", `refs/remotes/origin/${name}`, "HEAD");
    git(root, "symbolic-ref", "refs/remotes/origin/HEAD", `refs/remotes/origin/${name}`);
    return plan(root).branches;
  };
  const both = repo({ "README.md": "# x\n" });
  git(both, "branch", "dev");
  assert.deepEqual(withDefault(both, "dev"), { working: "dev", release: "main" });

  const only = repo({ "README.md": "# x\n" });
  git(only, "branch", "-m", "dev");
  assert.deepEqual(withDefault(only, "dev"), { working: "dev", release: "dev" });

  const trunk = repo({ "README.md": "# x\n" });
  git(trunk, "branch", "production");
  assert.equal(withDefault(trunk, "production").release, "production", "any other default is left as it was");
});

test("Biome is detected from its config or its dependency", () => {
  assert.equal(check(repo({ "govkit.json": "{}", "biome.json": "{}" })).biome, true);
  assert.equal(check(repo({ "govkit.json": "{}", "package.json": '{"devDependencies":{"@biomejs/biome":"^2"}}' })).biome, true);
  assert.equal(check(repo({ "govkit.json": "{}" })).biome, false);
});

test("the release-gate config template renders to valid JSON for each package manager", () => {
  const text = readFileSync(join(TEMPLATES, "release-gate.config.json"), "utf-8");
  assert.deepEqual(JSON.parse(fill(text, "")), JSON.parse(atRelease(LAST, "release-gate.config.json")));
  const c = commandsFor({ project: { packageManager: "pnpm" } });
  const cmds = JSON.parse(text.replaceAll("{{RUN}}", c.RUN).replaceAll("{{EXEC}}", c.EXEC)).checks.map((x) => x.cmd);
  assert.ok(cmds.every((x) => x.startsWith("pnpm ")), cmds.join("\n"));
});
