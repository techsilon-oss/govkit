// 0.22.0 (#66, part 2b/2c): Git AI notes v3 are read when present; govkit never writes them. The
// spec: git-ai-project/git-ai, specs/git_ai_standard_v3.0.0.md.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { localHost } from "../skills/govkit-init/templates/scripts/govkit-adapters.mjs";
import { aiMarkers, countRange, parseNoteV3, withNotes } from "../skills/govkit-init/templates/scripts/govkit-ai.mjs";
import { TEMPLATES } from "../skills/govkit-init/upgrade.mjs";
import { git, makeRepoWith, tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();
const makeRepo = makeRepoWith(tmp);

// In the spec's shape: a session key, a legacy 16-hex key, a human key, a quoted path.
const NOTE = [
  "src/main.rs",
  "  s_1a2b3c4d5e6f70::t_0f1e2d3c4b5a69 1-4,9-10,12",
  "  h_9a8b7c6d5e4f30 5-8",
  '"src/my lib.rs"',
  "  0123456789abcdef 1-10",
  "---",
  JSON.stringify({
    schema_version: "authorship/3.0.0",
    git_ai_version: "1.4.5",
    base_commit_sha: "abc",
    prompts: { "0123456789abcdef": { agent_id: { tool: "claude", id: "x", model: "opus" }, total_additions: 10, total_deletions: 0, accepted_lines: 10, overriden_lines: 0 } },
    sessions: { s_1a2b3c4d5e6f70: { agent_id: { tool: "cursor", id: "y", model: "gpt" } } },
    humans: { h_9a8b7c6d5e4f30: { author: "A Person <a@example.com>" } },
  }),
].join("\n");

test("ranges: single lines, spans and lists; anything else isn't a range", () => {
  assert.equal(countRange("1-4,9-10,12"), 7);
  assert.equal(countRange("5"), 1);
  for (const bad of ["", "0", "4-1", "1 - 2", "a"]) assert.equal(countRange(bad), null, bad);
});

test("a v3 note: AI lines from session and legacy keys, human lines from h_ keys, tool and model kept", () => {
  const n = parseNoteV3(NOTE);
  assert.equal(n.status, "ok");
  assert.equal(n.aiLines, 17);
  assert.equal(n.humanLines, 4);
  assert.deepEqual(n.files["src/my lib.rs"], { ai: 10, human: 0 });
  assert.deepEqual(n.agents, [{ tool: "cursor", model: "gpt" }, { tool: "claude", model: "opus" }]);
});

test("another schema_version is reported, never guessed; a note without --- is malformed", () => {
  assert.deepEqual(parseNoteV3(NOTE.replace("authorship/3.0.0", "authorship/4.0.0")), { status: "unknown-format", reason: 'schema_version "authorship/4.0.0"' });
  assert.equal(parseNoteV3("src/a.ts\n  h_1 1-2\n").status, "malformed");
  assert.equal(parseNoteV3(NOTE.replace(" 1-4,9-10,12", " 1-x")).status, "malformed");
  assert.match(parseNoteV3(NOTE.replace("h_9a8b7c6d5e4f30 5-8", "z_9 5-8")).reason, /unknown key "z_9"/);
});

test("in a repo: a note's answer wins over the trailer's, and is reported as its own signal", () => {
  const { root } = makeRepo();
  const base = git(root, "rev-parse", "HEAD");
  writeFileSync(join(root, "a.txt"), "1\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "feat: with a note (no trailer)");
  const sha = git(root, "rev-parse", "HEAD");
  writeFileSync(join(root, "a.txt"), "2\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "fix: no note\n\nCo-Authored-By: Claude <noreply@anthropic.com>");

  const plain = aiMarkers(`${base}..HEAD`, undefined, root);
  assert.deepEqual(withNotes(plain, root), plain, "no refs/notes/ai: the trailer answer, unchanged");

  git(root, "notes", "--ref=refs/notes/ai", "add", "-m", NOTE, sha);
  const out = withNotes(plain, root);
  assert.deepEqual([out[0].ai, out[0].signal, out[0].note.aiLines], [true, "git-ai-notes", 17]);
  assert.deepEqual([out[1].ai, out[1].signal], [true, "trailer"]);

  const cli = execFileSync("node", [join(TEMPLATES, "scripts/govkit-ai.mjs"), `${base}..HEAD`], { cwd: root, encoding: "utf-8" });
  assert.match(cli, /Git AI notes on 1/);
  assert.match(cli, /\[17 AI line\(s\), 4 human; cursor gpt, claude opus\]/);
  // govkit reads notes only: the notes ref is exactly what the test wrote.
  assert.equal(git(root, "notes", "--ref=refs/notes/ai", "list").split("\n").length, 1);
});

test("the host's merge methods, for the lost-notes warning; unknown without gh", () => {
  const host = localHost({ host: "github" }, { run: () => JSON.stringify({ squashMergeAllowed: true, rebaseMergeAllowed: false, mergeCommitAllowed: true }) });
  assert.deepEqual(host.mergeSettings(), { squash: true, rebase: false, merge: true });
  assert.equal(localHost({ host: "github" }, { run: () => null }).mergeSettings(), null);
  assert.equal(localHost({ host: "azure-devops" }).mergeSettings().unsupported, true);
});
