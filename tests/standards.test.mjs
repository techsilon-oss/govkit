// 0.17.0 (#61): govkit ships a default standard (docs/STANDARDS.md, owned), and a repo or company
// adds its own house standard on top (govkit.json standards.house). The doctor says which apply,
// and its findings are advisory: they never fail --ci.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { OWNED, TEMPLATES, apply, check } from "../skills/govkit-init/upgrade.mjs";
import { git, makeRepoWith, tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();
const makeRepo = makeRepoWith(tmp);
const read = (root, p) => readFileSync(join(root, p), "utf-8");
const commit = (root) => {
  git(root, "add", "-A");
  git(root, "commit", "-qm", "change");
};
const doctor = (root, ...args) => {
  try {
    return { code: 0, out: execFileSync("node", [join(TEMPLATES, "scripts/govkit-doctor.mjs"), ...args], { cwd: root, encoding: "utf-8", stdio: "pipe" }) };
  } catch (e) {
    return { code: e.status, out: String(e.stdout) };
  }
};
const setHouse = (root, house) => {
  const m = JSON.parse(read(root, "govkit.json"));
  m.standards = { house };
  writeFileSync(join(root, "govkit.json"), `${JSON.stringify(m, null, 2)}\n`);
};
/** The doctor's summary counts: the advisory standards findings must not change them. */
const summary = (out) => out.match(/\d+ ok · \d+ skipped by decision · \d+ missing/)[0];

test("docs/STANDARDS.md is an owned template, under the trackers module", () => {
  const e = OWNED.find((x) => x.path === "docs/STANDARDS.md");
  assert.equal(e?.guardrail, "trackers");
  const text = readFileSync(join(TEMPLATES, "docs/STANDARDS.md"), "utf-8");
  const ids = [...text.matchAll(/\*\*(STD-\d\d)\./g)].map((m) => m[1]);
  assert.equal(ids.length, new Set(ids).size, "rule IDs are unique");
  assert.deepEqual(ids, ids.map((_, i) => `STD-${String(i + 1).padStart(2, "0")}`), "numbered in order");
});

test("the CLAUDE.md block and the default standard name no company's private repo (DEC-007)", () => {
  for (const t of ["CLAUDE.md", "docs/STANDARDS.md", "govkit.json"]) {
    const text = readFileSync(join(TEMPLATES, t), "utf-8");
    assert.doesNotMatch(text, /dev-standards|TechSilon repos only|private, TechSilon/i, t);
  }
  assert.match(readFileSync(join(TEMPLATES, "CLAUDE.md"), "utf-8"), /docs\/STANDARDS\.md/);
});

test("default only: the doctor names govkit's standard and finds nothing", () => {
  const { root } = makeRepo();
  const { out } = doctor(root);
  assert.match(out, /📏 standards: govkit default \(docs\/STANDARDS\.md\)\n/);
  assert.doesNotMatch(out, /standards\.house|STANDARDS\.md is missing/);
});

test("a house standard as a file in the repo, and as an https link", () => {
  const { root } = makeRepo();
  writeFileSync(join(root, "HOUSE.md"), "# House\n");
  setHouse(root, "HOUSE.md");
  assert.match(doctor(root).out, /📏 standards: govkit default \(docs\/STANDARDS\.md\) \+ house: HOUSE\.md\n/);
  setHouse(root, "https://example.com/standard.md");
  assert.match(doctor(root).out, /\+ house: https:\/\/example\.com\/standard\.md \(a link: not checked\)/);
});

test("a missing house path, one outside the repo, or a non-https link: advisory, --ci unchanged", () => {
  const { root } = makeRepo();
  const before = doctor(root, "--ci");
  for (const [house, said] of [
    ["docs/NOPE.md", /standards\.house names docs\/NOPE\.md, which does not exist/],
    ["../outside.md", /standards\.house "\.\.\/outside\.md" points outside the repo/],
    ["http://example.com/s.md", /must be a file in the repo or an https:\/\/ link/],
    [42, /must be a path or an https:\/\/ link, not 42/],
  ]) {
    setHouse(root, house);
    const r = doctor(root, "--ci");
    assert.match(r.out, said);
    assert.match(r.out, /fix: .*trackers\.md#the-working-standard-and-a-house-standard/);
    assert.equal(r.code, before.code, `--ci exit code unchanged for ${house}`);
    assert.equal(summary(r.out), summary(before.out));
  }
});

test("a repo from 0.16.0 has no STANDARDS.md: the doctor says so, the upgrade offers it and adds it", () => {
  const { root } = makeRepo("v0.16.0");
  assert.ok(!existsSync(join(root, "docs/STANDARDS.md")));
  const before = doctor(root, "--ci");
  assert.match(before.out, /docs\/STANDARDS\.md is missing: \/govkit-init --upgrade adds it/);
  const r = check(root);
  assert.equal(r.files.find((f) => f.path === "docs/STANDARDS.md").status, "missing");
  assert.equal(r.claudeBlock.status, "outdated", "the old block, unedited, is offered the new one");
  apply(["docs/STANDARDS.md", "CLAUDE.md"], root);
  assert.equal(read(root, "docs/STANDARDS.md"), readFileSync(join(TEMPLATES, "docs/STANDARDS.md"), "utf-8"));
  assert.doesNotMatch(read(root, "CLAUDE.md"), /dev-standards/);
  assert.equal(check(root).files.find((f) => f.path === "docs/STANDARDS.md").status, "current");
  assert.doesNotMatch(doctor(root).out, /STANDARDS\.md is missing/);
});

test("with the trackers module off, the doctor prints no standards line", () => {
  const { root } = makeRepo();
  const m = JSON.parse(read(root, "govkit.json"));
  m.guardrails.trackers = { enabled: false, skippedReason: "test" };
  writeFileSync(join(root, "govkit.json"), `${JSON.stringify(m, null, 2)}\n`);
  rmSync(join(root, "docs/STANDARDS.md"));
  assert.doesNotMatch(doctor(root).out, /📏 standards/);
});
