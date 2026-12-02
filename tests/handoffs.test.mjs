// skills/govkit-session/handoffs.mjs (#48): keep the hub's Session Handoff short, and number lessons.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { apply, config, nextLesson, plan, splitHub } from "../skills/govkit-session/handoffs.mjs";
import { GOVKIT, tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();
const SCRIPT = join(GOVKIT, "skills/govkit-session/handoffs.mjs");

const session = (n) => `### Session ${n} — 2026-0${n}-01 — work ${n}\n- shipped ${n}\n- next ${n}`;
const hubOldestFirst = (ns) =>
  `# Hub\n\n## Current Status\n\n- live\n\n## Session Handoff\n\n> One entry per session.\n\n${ns.map(session).join("\n\n")}\n`;
const hubWithAfter = (ns) => `${hubOldestFirst(ns)}\n## Appendix\n\n- stays\n`;

test("splitHub finds the entries, the intro and what comes after", () => {
  const s = splitHub(hubWithAfter([1, 2]));
  assert.deepEqual(s.entries.map((e) => e.n), [1, 2]);
  assert.match(s.intro, /One entry per session/);
  assert.match(s.after, /^## Appendix/);
  assert.equal(splitHub("# no handoff section\n"), null);
});

test("plan keeps the highest-numbered entries, in either order", () => {
  const p = plan(hubOldestFirst([1, 2, 3, 4, 5, 6, 7]), 5);
  assert.deepEqual(p.move.map((e) => e.n), [1, 2]);
  assert.deepEqual(p.stay.map((e) => e.n), [3, 4, 5, 6, 7]);
  const newestFirst = plan(hubOldestFirst([7, 6, 5, 4, 3, 2, 1]), 2);
  assert.deepEqual(newestFirst.stay.map((e) => e.n), [7, 6]);
});

test("apply moves entries unchanged, keeps the hub's order and what follows, and never duplicates", () => {
  const hub = hubWithAfter([1, 2, 3]);
  const p = plan(hub, 1);
  const out = apply(hub, null, p, "docs/PROJECT-HUB.md", "docs/archive/SESSION-HANDOFFS.md");
  assert.ok(out.hub.includes(session(3)));
  assert.ok(!out.hub.includes("### Session 1 "));
  assert.match(out.hub, /## Appendix\n\n- stays/);
  assert.match(out.hub, /> One entry per session\./);
  assert.ok(out.archive.includes(session(1)) && out.archive.includes(session(2)));
  assert.ok(out.archive.indexOf("Session 1 ") < out.archive.indexOf("Session 2 "));
  assert.match(out.archive, /\[PROJECT-HUB\.md\]\(\.\.\/PROJECT-HUB\.md\)/);
  // Run again with the same archive: nothing is added twice.
  const again = apply(hub, out.archive, p, "docs/PROJECT-HUB.md", "docs/archive/SESSION-HANDOFFS.md");
  assert.equal(again.archive.match(/### Session 1 /g).length, 1);
});

test("nextLesson counts up from the highest id, three digits", () => {
  assert.equal(nextLesson(null), "L-001");
  assert.equal(nextLesson("## L-001 a\n## L-009 b\nsee L-003"), "L-010");
  assert.equal(nextLesson("L-999"), "L-1000");
});

test("config: each step is skipped when its path is not set; keep defaults to 5", () => {
  const root = tmp("govkit-handoffs-");
  assert.deepEqual(config(root), { hub: "docs/PROJECT-HUB.md", handoffs: null, lessons: null });
  writeFileSync(join(root, "govkit.json"), JSON.stringify({ guardrails: { trackers: { handoffs: { archive: "a.md" }, lessons: "L.md" } } }));
  assert.deepEqual(config(root), { hub: "docs/PROJECT-HUB.md", handoffs: { archive: "a.md", keep: 5 }, lessons: "L.md" });
});

test("the command: skipped when not set; --dry-run writes nothing; archive moves and says so", () => {
  const root = tmp("govkit-handoffs-");
  const run = (...a) => execFileSync("node", [SCRIPT, ...a], { cwd: root, encoding: "utf-8" });
  mkdirSync(join(root, "docs"));
  const hub = hubOldestFirst([1, 2, 3]);
  writeFileSync(join(root, "docs/PROJECT-HUB.md"), hub);
  assert.match(run("archive"), /not set .* Skipped/);
  assert.match(run("lessons", "next"), /not set .* Skipped/);

  writeFileSync(
    join(root, "govkit.json"),
    JSON.stringify({ guardrails: { trackers: { handoffs: { archive: "docs/archive/SESSION-HANDOFFS.md", keep: 2 }, lessons: "docs/LESSONS.md" } } }),
  );
  assert.match(run("archive", "--dry-run"), /would move session\(s\) 1 from/);
  assert.equal(readFileSync(join(root, "docs/PROJECT-HUB.md"), "utf-8"), hub);
  assert.equal(existsSync(join(root, "docs/archive/SESSION-HANDOFFS.md")), false);

  assert.match(run("archive"), /moved session\(s\) 1 to docs\/archive\/SESSION-HANDOFFS\.md/);
  assert.ok(!readFileSync(join(root, "docs/PROJECT-HUB.md"), "utf-8").includes("### Session 1 "));
  assert.match(run("archive"), /Nothing to move/);

  assert.equal(run("lessons", "next").trim(), "L-001");
});

test("the doctor reports a lessons file that govkit.json names but the repo lacks", () => {
  const root = tmp("govkit-handoffs-");
  const doctor = () => execFileSync("node", [join(GOVKIT, "skills/govkit-init/templates/scripts/govkit-doctor.mjs")], { cwd: root, encoding: "utf-8" });
  mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "docs/PROJECT-HUB.md"), "# Hub\n");
  writeFileSync(join(root, "govkit.json"), JSON.stringify({ guardrails: { trackers: { enabled: true, expects: ["docs/PROJECT-HUB.md"], lessons: "docs/LESSONS.md" } } }));
  assert.match(doctor(), /missing docs\/LESSONS\.md \(guardrails\.trackers\.lessons\)/);
  writeFileSync(join(root, "docs/LESSONS.md"), "# Lessons\n");
  assert.match(doctor(), /✅ trackers/);
});
