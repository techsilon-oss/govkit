// 0.18.0 (#82): a team is told when its repo is behind the installed govkit (session-start hook,
// once per version, no network) and when a newer govkit is out (/govkit-session status, cached a day).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { behindNotice, compare, latestRelease, noticeOnce, parse, status } from "../skills/govkit-session/updates.mjs";
import { TEMPLATES } from "../skills/govkit-init/upgrade.mjs";
import { GOVKIT, git, makeRepoWith, tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();
const makeRepo = makeRepoWith(tmp);
const setManifest = (root, change) => {
  const m = JSON.parse(readFileSync(join(root, "govkit.json"), "utf-8"));
  change(m);
  writeFileSync(join(root, "govkit.json"), `${JSON.stringify(m, null, 2)}\n`);
  return m;
};
const hook = (root, mode = "session-start") =>
  execFileSync("node", [join(GOVKIT, "hooks/docs-freshness.mjs"), mode], {
    cwd: root,
    input: JSON.stringify({ cwd: root, session_id: `t${Math.random().toString(36).slice(2)}` }),
    encoding: "utf-8",
    stdio: ["pipe", "pipe", "pipe"],
  });

/** A local stand-in for GitHub's latest-release API. */
async function releaseServer(body, statusCode = 200) {
  let hits = 0;
  const server = createServer((_req, res) => {
    hits += 1;
    res.writeHead(statusCode, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}/latest`, hits: () => hits, close: () => new Promise((r) => server.close(r)) };
}

test("versions: parse and compare", () => {
  assert.deepEqual(parse("v0.17.0"), [0, 17, 0]);
  assert.equal(parse("{{GOVKIT_VERSION}}"), null);
  assert.ok(compare("0.9.2", "0.10.0") < 0);
  assert.equal(compare("0.17.0", "0.17.0"), 0);
  assert.equal(compare("mixed", "0.17.0"), 0, "unknown never reads as behind");
});

test("the notice: only when the repo is behind, and never when turned off", () => {
  assert.match(behindNotice({ govkitVersion: "0.14.0" }, "0.18.0"), /files are from 0\.14\.0; govkit 0\.18\.0 is installed.*\/govkit-init --upgrade.*v0\.18\.0\/CHANGELOG\.md/);
  assert.equal(behindNotice({ govkitVersion: "0.18.0" }, "0.18.0"), null);
  assert.equal(behindNotice({ govkitVersion: "0.19.0" }, "0.18.0"), null, "ahead (govkit itself, in place)");
  assert.equal(behindNotice({}, "0.18.0"), null, "no govkitVersion");
  assert.equal(behindNotice({ govkitVersion: "0.14.0", updates: { notice: false } }, "0.18.0"), null);
});

test("the session-start hook tells a behind repo once per installed version", () => {
  const { root } = makeRepo();
  setManifest(root, (m) => (m.govkitVersion = "0.1.0"));
  assert.match(hook(root), /govkit: this repo's govkit files are from 0\.1\.0/);
  assert.doesNotMatch(hook(root), /govkit files are from/, "told once");
  // A new installed version is told again.
  const state = join(git(root, "rev-parse", "--absolute-git-dir"), "govkit", "update-notice.json");
  assert.ok(existsSync(state));
  assert.ok(noticeOnce(root, { govkitVersion: "0.1.0" }, "99.0.0"));
});

test("the hook says it even with the doc-sync checks off, and not with updates.notice false", () => {
  const { root } = makeRepo();
  setManifest(root, (m) => {
    m.govkitVersion = "0.1.0";
    m.guardrails["docs-sync-check"] = { enabled: false, skippedReason: "test" };
  });
  assert.match(hook(root), /govkit files are from 0\.1\.0/);
  const { root: quiet } = makeRepo();
  setManifest(quiet, (m) => {
    m.govkitVersion = "0.1.0";
    m.updates = { notice: false };
  });
  assert.doesNotMatch(hook(quiet), /govkit files are from/);
});

test("the doctor shows the same line, and it never changes --ci", () => {
  const run = (root) => {
    try {
      return { code: 0, out: execFileSync("node", [join(TEMPLATES, "scripts/govkit-doctor.mjs"), "--ci"], { cwd: root, encoding: "utf-8", stdio: "pipe" }) };
    } catch (e) {
      return { code: e.status, out: String(e.stdout) };
    }
  };
  const { root } = makeRepo();
  const before = run(root);
  assert.doesNotMatch(before.out, /govkit files are from/);
  setManifest(root, (m) => (m.govkitVersion = "0.1.0"));
  const after = run(root);
  assert.match(after.out, /⬆️ {2}This repo's govkit files are from 0\.1\.0; this doctor is govkit \d+\.\d+\.\d+\. Run \/govkit-init --upgrade\./);
  assert.equal(after.code, before.code);
});

test("the latest release: fetched once, then cached for a day; a failure is reported, not thrown", async () => {
  const { root } = makeRepo();
  const srv = await releaseServer({ tag_name: "v99.0.0" });
  try {
    const now = Date.parse("2026-12-02T10:00:00Z");
    assert.deepEqual(await latestRelease(root, { url: srv.url, now }), { latest: "99.0.0", from: "network" });
    assert.deepEqual(await latestRelease(root, { url: srv.url, now: now + 3600_000 }), { latest: "99.0.0", from: "cache" });
    assert.equal(srv.hits(), 1);
    assert.equal((await latestRelease(root, { url: srv.url, now: now + 25 * 3600_000 })).from, "network", "a day later: asked again");
  } finally {
    await srv.close();
  }
  const { root: other } = makeRepo();
  const down = await releaseServer({ message: "rate limited" }, 403);
  try {
    assert.deepEqual(await latestRelease(other, { url: down.url }), { latest: null, error: "HTTP 403" });
  } finally {
    await down.close();
  }
});

test("status: newer release, none newer, and the check turned off", async () => {
  const { root } = makeRepo();
  const srv = await releaseServer({ tag_name: "v99.0.0" });
  try {
    let lines = await status(root, { url: srv.url, installed: "0.18.0" });
    assert.match(lines.join("\n"), /🆕 govkit 99\.0\.0 is out; 0\.18\.0 is installed/);
    lines = await status(root, { url: srv.url, installed: "99.0.0" });
    assert.match(lines.join("\n"), /✅ No newer govkit release/);
    setManifest(root, (m) => (m.updates = { check: false }));
    const before = srv.hits();
    lines = await status(root, { url: srv.url, installed: "0.18.0" });
    assert.match(lines.join("\n"), /not checked \(govkit\.json updates\.check is false\)/);
    assert.equal(srv.hits(), before, "no request when turned off");
  } finally {
    await srv.close();
  }
});
