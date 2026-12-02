// 0.16.0 (#29): the 0.8.0 aliases are gone. --upgrade removes an untouched `sdlc-docs:*` alias and
// keeps one the user changed; the doctor's --ci fails where an old name would run, never on a
// mention in a doc or on a project's own /sdlc skill.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PKG_SCRIPTS, TEMPLATES, anchorOf, apply, check, lostLines, packagePlan, upgradeSections } from "../skills/govkit-init/upgrade.mjs";
import { GOVKIT, git, makeRepoWith, tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();
const makeRepo = makeRepoWith(tmp);
const read = (root, p) => readFileSync(join(root, p), "utf-8");
const commit = (root) => {
  git(root, "add", "-A");
  git(root, "commit", "-qm", "change");
};

/** A repo upgraded to 0.8.0..0.15.x: docsync:* plus the three aliases 0.8.0 left behind. */
function repoWithAliases(edit = (s) => s) {
  const { root } = makeRepo("v0.13.2");
  const pkg = JSON.parse(read(root, "package.json"));
  const scripts = {};
  for (const [k, v] of Object.entries(pkg.scripts)) {
    scripts[k] = v;
    if (k.startsWith("docsync:")) scripts[k.replace("docsync:", "sdlc-docs:")] = `npm run ${k}`;
  }
  pkg.scripts = edit(scripts);
  writeFileSync(join(root, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  commit(root);
  return root;
}

test("the /sdlc and /sdlc-docs alias skills are gone", () => {
  assert.ok(!existsSync(join(GOVKIT, "skills/sdlc")));
  assert.ok(!existsSync(join(GOVKIT, "skills/sdlc-docs")));
});

test("untouched aliases: offered as package.json#scripts, removed by line, nothing else moves", () => {
  const root = repoWithAliases();
  const before = read(root, "package.json");
  const r = check(root);
  assert.equal(r.packageJson.status, "migrate");
  assert.deepEqual(r.packageJson.changes.map((c) => [c.key, Boolean(c.remove)]), [
    ["sdlc-docs:audit", true],
    ["sdlc-docs:gate", true],
    ["sdlc-docs:report", true],
  ]);
  apply([PKG_SCRIPTS], root);
  const after = read(root, "package.json");
  assert.equal(after.split("\n").length, before.split("\n").length - 3);
  const scripts = JSON.parse(after).scripts;
  assert.ok(!Object.keys(scripts).some((k) => k.startsWith("sdlc-docs:")));
  assert.equal(scripts["docsync:gate"], "node scripts/govkit-docsync.mjs audit --gate");
  assert.equal(check(root).packageJson.status, "current");
});

test("a changed alias is kept and reported; the others still go", () => {
  const root = repoWithAliases((s) => ({ ...s, "sdlc-docs:report": "npm run docsync:report -- --json" }));
  const plan = packagePlan(root);
  assert.deepEqual(plan.changes.map((c) => c.key), ["sdlc-docs:audit", "sdlc-docs:gate"]);
  assert.deepEqual(plan.kept, [{ key: "sdlc-docs:report", value: "npm run docsync:report -- --json", reason: "changed in this repo" }]);
  assert.equal(JSON.parse(plan.text).scripts["sdlc-docs:report"], "npm run docsync:report -- --json");
});

test("an alias that is the last script: the entry before it loses its comma, and the file parses", () => {
  const root = repoWithAliases((s) => {
    const { "sdlc-docs:audit": a, ...rest } = s;
    return { ...rest, "sdlc-docs:audit": a };
  });
  const plan = packagePlan(root);
  assert.equal(plan.status, "migrate");
  const scripts = JSON.parse(plan.text).scripts;
  assert.equal(scripts["sdlc-docs:audit"], undefined);
  assert.equal(scripts["supabase:whoami"], "node scripts/supabase.mjs --whoami");
});

test("package.json#scripts is refused while the runner rename is pending: it comes with that file", () => {
  const { root } = makeRepo("v0.7.0");
  assert.throws(() => apply([PKG_SCRIPTS], root), /change with scripts\/govkit-docsync\.mjs/);
});

// ------------------------------------------------------------------ the doctor

const doctor = (root, ...args) => {
  try {
    return { code: 0, out: execFileSync("node", [join(TEMPLATES, "scripts/govkit-doctor.mjs"), ...args], { cwd: root, encoding: "utf-8", stdio: "pipe" }) };
  } catch (e) {
    return { code: e.status, out: String(e.stdout) };
  }
};

test("--ci fails on a workflow that runs an old script, and on a package.json script that does", () => {
  const { root } = makeRepo();
  mkdirSync(join(root, ".github/workflows"), { recursive: true });
  writeFileSync(join(root, ".github/workflows/ci.yml"), "jobs:\n  docs:\n    steps:\n      - run: npm run sdlc-docs:gate\n");
  commit(root);
  let r = doctor(root, "--ci");
  assert.equal(r.code, 1);
  assert.match(r.out, /❌ \.github\/workflows\/ci\.yml:4/);
  assert.match(r.out, /1 of them would run a name that no longer exists/);

  writeFileSync(join(root, ".github/workflows/ci.yml"), "jobs: {}\n");
  writeFileSync(join(root, "package.json"), `${JSON.stringify({ scripts: { lint: "npm run sdlc-docs:audit" } }, null, 2)}\n`);
  r = doctor(root, "--ci");
  assert.match(r.out, /❌ package\.json:3 .*run by "lint"/);
  assert.equal(r.code, 1);
});

test("--ci does not fail on a mention in a doc, or on /sdlc in a repo with its own /sdlc skill", () => {
  const { root } = makeRepo();
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(join(root, "docs/history.md"), "We used to run npm run sdlc-docs:gate.\n");
  mkdirSync(join(root, ".claude/skills/sdlc"), { recursive: true });
  writeFileSync(join(root, "CLAUDE.md"), `${read(root, "CLAUDE.md")}\nRun /sdlc first.\n`);
  const r = doctor(root, "--ci");
  assert.match(r.out, /docs\/history\.md:1/);
  assert.doesNotMatch(r.out, /❌ docs\/history/);
  assert.doesNotMatch(r.out, /\/sdlc \(now/);
  assert.doesNotMatch(r.out, /would run a name that no longer exists/);
});

// ------------------------------------------------------------------ #60: what the upgrade leaves to you

test("REVIEW lists tracked files outside govkit's own that still name an old script, and honours oldNames.ignore", () => {
  const root = repoWithAliases();
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(join(root, "docs/deploy.md"), "Steps\n\nRun npm run sdlc-docs:gate first.\n");
  writeFileSync(join(root, "CHANGELOG.md"), "- moved scripts/sdlc-docs.mjs\n");
  commit(root);
  let review = check(root).review;
  assert.deepEqual(review.map((o) => `${o.file}:${o.line}`), ["docs/deploy.md:3"]);
  // package.json is the upgrade's own change, CHANGELOG is history: neither is listed.
  const m = JSON.parse(read(root, "govkit.json"));
  m.oldNames = { ignore: ["docs/deploy.md:3"] };
  writeFileSync(join(root, "govkit.json"), `${JSON.stringify(m, null, 2)}\n`);
  commit(root);
  review = check(root).review;
  assert.deepEqual(review, []);
});

test("an edited owned file says which of its lines replacing it would lose, or that it loses nothing", () => {
  assert.deepEqual(lostLines("a\n\nb\n  c\n", "a\nc\nd\n"), [{ line: 3, text: "b" }]);
  assert.deepEqual(lostLines("a\r\nb\r\n", "b\na\nnew\n"), []);

  const { root } = makeRepo();
  const p = join(root, "scripts/docs-sync-check.mjs");
  writeFileSync(p, `${readFileSync(p, "utf-8")}\n// our own check\n`);
  commit(root);
  const f = check(root).files.find((x) => x.path === "scripts/docs-sync-check.mjs");
  assert.equal(f.status, "edited");
  assert.deepEqual(f.loses.map((l) => l.text), ["// our own check"]);
});

test("the upgrade path: the UPGRADING.md sections between the recorded version and the installed one", () => {
  const text = "# x\n\n## 0.15 → 0.16\n\n## 0.9 → 0.10\n\n## 0.7 → 0.8\n";
  const heads = (from, to) => upgradeSections(from, to, text).map((s) => s.heading);
  assert.deepEqual(heads("0.7.0", "0.16.0"), ["0.7 → 0.8", "0.9 → 0.10", "0.15 → 0.16"]);
  assert.deepEqual(heads("0.8.0", "0.15.2"), ["0.9 → 0.10"]);
  assert.deepEqual(heads("0.16.0", "0.16.0"), []);
  assert.deepEqual(heads(null, "0.16.0"), []);
  assert.deepEqual(heads("mixed", "0.16.0"), []);
  assert.equal(anchorOf("0.15 → 0.16"), "015--016");
  // The real file: every heading it has resolves to an anchor the README-style test can check.
  const real = upgradeSections("0.1.0", "99.0.0");
  assert.ok(real.some((s) => s.anchor === "015--016"));
});
