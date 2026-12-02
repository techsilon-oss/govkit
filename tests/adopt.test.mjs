// 0.19.0 (#84): /govkit-init --adopt brings govkit into a repo that already has its own
// guardrails. It finds the equivalents by purpose and writes govkit.json only.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { manifestFor, plan, write } from "../skills/govkit-init/adopt.mjs";
import { TEMPLATES, check } from "../skills/govkit-init/upgrade.mjs";
import { git, tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();

/** A repo with its own TypeScript checks, husky hooks, its own workflows and status docs. */
function ownGuardrailsRepo() {
  const root = tmp("govkit-adopt-");
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "core.autocrlf", "false");
  const put = (p, text) => {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  };
  put(
    "package.json",
    `${JSON.stringify(
      {
        name: "shop-web",
        scripts: {
          test: "vitest run",
          "release-gate": "tsx scripts/release-gate.ts",
          "docs:audit": "tsx scripts/sdlc-docs.ts audit",
          "docs:sync-check": "tsx scripts/docs-sync-check.ts",
        },
      },
      null,
      2,
    )}\n`,
  );
  put("scripts/release-gate.ts", "// the repo's own gate\n");
  put("scripts/sdlc-docs.ts", "// the repo's own doc-sync\n");
  put("scripts/docs-sync-check.ts", "// the repo's own freshness check\n");
  put("src/lib/supabase.ts", "// an app's Supabase client: not a guardrail\n");
  put(".husky/pre-commit", "npx lint-staged\n");
  put(".github/workflows/ci.yml", "jobs:\n  test:\n    steps:\n      - run: npm test\n");
  put(".github/workflows/docs-audit.yml", "jobs:\n  audit:\n    steps:\n      - run: npm run docs:audit\n");
  put(".github/workflows/deploy.yml", "jobs:\n  deploy:\n    steps:\n      - run: ./deploy.sh\n");
  put("CLAUDE.md", "# Shop\n\nOur rules.\n");
  put("tasks/NEXT_PRIORITIES.md", "# Next\n\nlast checked 2026-12-01\n");
  put(".govkit/session.md", "## On start\n- Read the runbook.\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "init");
  return root;
}

const byGuardrail = (p) => Object.fromEntries(p.found.map((f) => [f.guardrail, f.matches.map((m) => m.path)]));

test("plan finds each equivalent by purpose, under other names and languages", () => {
  const p = plan(ownGuardrailsRepo());
  const g = byGuardrail(p);
  assert.deepEqual(g["release-gate"], ["scripts/release-gate.ts", 'package.json script "release-gate"']);
  assert.deepEqual(g["doc-sync"], [".github/workflows/docs-audit.yml", "scripts/sdlc-docs.ts", 'package.json script "docs:audit"']);
  assert.deepEqual(g["docs-sync-check"], ["scripts/docs-sync-check.ts", 'package.json script "docs:sync-check"']);
  assert.deepEqual(g["pre-push-hook"], [".husky/pre-commit"]);
  assert.deepEqual(g.ci, [".github/workflows/ci.yml"], "a workflow that runs no tests is not CI");
  assert.equal(g["supabase-account"], undefined, "an app's Supabase client is not a guardrail");
  assert.equal(g.versioning, undefined);
  assert.deepEqual(p.trackers, ["CLAUDE.md", "tasks/NEXT_PRIORITIES.md"]);
  assert.deepEqual(p.branches, { working: "main", release: "main" });
  assert.equal(p.sessionSteps, true);
  assert.equal(p.project, "shop-web");
});

test("write puts govkit.json in the repo and nothing else; each equivalent is a recorded decision", () => {
  const root = ownGuardrailsRepo();
  write(root, { today: "2026-12-02", version: "0.19.0" });
  assert.equal(git(root, "status", "--porcelain"), "?? govkit.json");
  const m = JSON.parse(readFileSync(join(root, "govkit.json"), "utf-8"));
  assert.equal(m.guardrails["doc-sync"].enabled, false);
  assert.match(m.guardrails["doc-sync"].skippedReason, /^Covered by the repo's own \.github\/workflows\/docs-audit\.yml, scripts\/sdlc-docs\.ts, package\.json script "docs:audit" \(adopted 2026-12-02\)\.$/);
  assert.equal(m.guardrails["supabase-account"].skippedReason, "The repo does not use Supabase.");
  assert.equal(m.guardrails.versioning.enabled, true, "nothing found: stays on, the doctor reports it");
  assert.deepEqual(m.guardrails.trackers.expects, ["CLAUDE.md", "tasks/NEXT_PRIORITIES.md"]);
  assert.deepEqual(m.guardrails["docs-sync-check"].bootstrapDocs, ["tasks/NEXT_PRIORITIES.md"], "CLAUDE.md holds rules, not status");
  assert.equal(m.guardrails.trackers.lessons, undefined, "no docs/LESSONS.md here: not imposed");
  assert.equal(m.guardrails.trackers.handoffs, undefined, "no hub here: no archive step");
  assert.equal(m.adopted.govkitVersion, "0.19.0");
  assert.equal(m.project.name, "shop-web");

  // The doctor reads each adopted equivalent as a decision, and the trackers as present.
  let out = "";
  try {
    out = execFileSync("node", [join(TEMPLATES, "scripts/govkit-doctor.mjs")], { cwd: root, encoding: "utf-8", stdio: "pipe" });
  } catch (e) {
    out = String(e.stdout);
  }
  assert.match(out, /⏭️ {2}doc-sync — skipped: Covered by the repo's own/);
  assert.match(out, /⏭️ {2}release-gate — skipped: Covered by the repo's own scripts\/release-gate\.ts/);
  assert.match(out, /✅ trackers/);

  // --upgrade offers govkit's own files as missing, and none of the repo's are touched.
  const r = check(root);
  assert.equal(r.files.find((f) => f.path === "docs/STANDARDS.md").status, "missing");
  assert.equal(r.files.find((f) => f.path === "scripts/govkit-docsync.mjs").status, "skipped");
});

test("--keep leaves a wrong match on; --skip turns off one nothing matched", () => {
  const p = plan(ownGuardrailsRepo());
  const m = manifestFor(p, { keep: ["pre-push-hook"], skip: ["versioning"], today: "2026-12-02" });
  assert.equal(m.guardrails["pre-push-hook"].enabled, true);
  assert.equal(m.guardrails.versioning.enabled, false);
  assert.equal(m.guardrails.versioning.skippedReason, "Turned off when adopting govkit (2026-12-02).");
  assert.throws(() => manifestFor(p, { skip: ["nope"] }), /no guardrail named "nope"/);
});

test("a repo that already has govkit.json is refused, and pointed at --upgrade", () => {
  const root = ownGuardrailsRepo();
  writeFileSync(join(root, "govkit.json"), "{}\n");
  assert.match(plan(root).refused, /--upgrade/);
  assert.throws(() => write(root), /--upgrade/);
  assert.equal(readFileSync(join(root, "govkit.json"), "utf-8"), "{}\n", "not overwritten");
});

test("a repo with nothing of its own: plan finds nothing, and says a plain init fits better", () => {
  const root = tmp("govkit-adopt-empty-");
  git(root, "init", "-q", "-b", "main");
  writeFileSync(join(root, "README.md"), "# x\n");
  git(root, "add", "-A");
  git(root, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-qm", "init");
  const p = plan(root);
  assert.deepEqual(p.found, []);
  assert.deepEqual(p.trackers, []);
  const out = execFileSync("node", [join(TEMPLATES, "..", "adopt.mjs"), "plan"], { cwd: root, encoding: "utf-8" });
  assert.match(out, /A plain \/govkit-init fits this repo better/);
});
