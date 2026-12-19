// Tests for the kit registry and security-kit, the first kit with a status command (#65).
// kits.json is the one list of companion kits. kits.mjs reads it: `list` shows each kit's state in a
// repo, `report` reads a kit's `status --json` output (never runs the kit), `decline` records a no.
// A repo without security-kit.json gets one offer line and nothing run; output that breaks the
// contract is a finding, never a crash.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { decline, kitState, listKits, loadKits, parseStatus, renderList, renderStatus } from "../skills/govkit-init/kits.mjs";
import { GOVKIT, tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();
const KITS = join(GOVKIT, "skills/govkit-init/kits.mjs");
const DOCTOR = join(GOVKIT, "skills/govkit-init/templates/scripts/govkit-doctor.mjs");
const kits = loadKits();
const modules = JSON.parse(readFileSync(join(GOVKIT, "module.json"), "utf-8")).modules;

function makeRepo(files = {}) {
  const root = tmp("govkit-kits-");
  const all = { "govkit.json": JSON.stringify({ govkitVersion: "0.24.0", guardrails: {} }), ...files };
  for (const [p, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  return root;
}

function snapshot(root) {
  const out = {};
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[p] = readFileSync(p, "utf-8");
    }
  };
  walk(root);
  return out;
}

/** The "not set up" (offer) part of `list`'s text. */
const offerPart = (text) => /not set up here[^\n]*\n((?: {2}.*\n?)*)/.exec(text)?.[1] ?? "";

const run = (script, root, args, input) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf-8", input });

const status = (over = {}) => ({
  kit: "security-kit",
  version: "0.1.0",
  configured: true,
  checks: [
    { id: "secrets", state: "ok", reason: "no secrets found", findings: 0 },
    { id: "sbom", state: "ok", reason: "SBOM for v1.2.0", findings: 0 },
  ],
  ok: true,
  ...over,
});

/**
 * A fake `security-kit` on PATH that prints the fixture for `status --json`, then the pipe the
 * skills use: its stdout into `kits.mjs report security-kit`.
 */
function viaFakeKit(root, fixtureText) {
  const bin = tmp("govkit-fakekit-");
  writeFileSync(join(bin, "status.json"), fixtureText);
  writeFileSync(
    join(bin, "fake.mjs"),
    `import { readFileSync } from "node:fs";\nif (process.argv.slice(2).join(" ") !== "status --json") process.exit(2);\nprocess.stdout.write(readFileSync(new URL("./status.json", import.meta.url), "utf-8"));\n`,
  );
  writeFileSync(join(bin, "security-kit"), `#!/bin/sh\nexec "${process.execPath.replace(/\\/g, "/")}" "$(dirname "$0")/fake.mjs" "$@"\n`);
  chmodSync(join(bin, "security-kit"), 0o755);
  writeFileSync(join(bin, "security-kit.cmd"), `@"${process.execPath}" "%~dp0fake.mjs" %*\r\n`);
  const env = { ...process.env };
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  env[pathKey] = `${bin}${process.platform === "win32" ? ";" : ":"}${env[pathKey]}`;
  const kit = spawnSync("security-kit status --json", { cwd: root, encoding: "utf-8", shell: true, env });
  assert.equal(kit.status, 0, `the fake security-kit ran: ${kit.stderr}`);
  return run(KITS, root, ["report", "security-kit"], kit.stdout);
}

// ------------------------------------------------------------------ the registry

test("the registry: unique ids, the fields every kit needs, and real modules for connected kits", () => {
  const ids = kits.map((k) => k.id);
  assert.equal(ids.length, new Set(ids).size);
  for (const k of kits) {
    assert.match(k.repo, /^https:\/\/github\.com\/techsilon-oss\/[\w-]+$/, k.id);
    assert.ok(k.youGet && k.setUp, `${k.id}: youGet and setUp`);
    assert.ok(["detected", "copy", "none"].includes(k.connection), `${k.id}: connection ${k.connection}`);
    if (k.connection === "detected") assert.ok(k.detect && k.module, `${k.id}: a detected kit names its file and module`);
    if (k.module) assert.ok(modules.some((m) => m.id === k.module), `${k.id}: module ${k.module} is in module.json`);
    if (k.connection === "none") assert.equal(k.status, null, `${k.id}: not connected, so no status command`);
  }
  // The state each kit really has today, not features it doesn't have.
  assert.deepEqual(Object.fromEntries(kits.map((k) => [k.id, k.connection])), {
    "docs-kit": "detected",
    "security-kit": "detected",
    "release-gate-kit": "copy",
    "qa-kit": "none",
    "gh-runner-kit": "none",
  });
  assert.equal(kits.find((k) => k.id === "security-kit").status, "npx --no-install security-kit status --json");
});

test("the README's family table lists every kit in the registry", () => {
  const readme = readFileSync(join(GOVKIT, "README.md"), "utf-8");
  const family = readme.slice(readme.indexOf("## The govkit family"), readme.indexOf("### Where does a change go?"));
  for (const k of kits) assert.ok(family.includes(`[${k.id}](${k.repo})`), `${k.id} is in the family table`);
});

// ------------------------------------------------------------------ list

test("no security-kit.json: list offers security-kit once, runs nothing, changes nothing", () => {
  const root = makeRepo({
    // a planted security-kit that would leave a mark if anything ran it
    "node_modules/.bin/security-kit": "#!/bin/sh\ntouch RAN\n",
    "node_modules/.bin/security-kit.cmd": "@echo. > RAN\r\n",
  });
  const before = snapshot(root);
  const out = run(KITS, root, ["list"]);
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stdout.match(/security-kit:/g)?.length, 1, "named once");
  assert.match(offerPart(out.stdout), /^ {2}security-kit: A check for secrets/m);
  assert.match(offerPart(out.stdout), /^ {2}docs-kit: /m, "the offer is generic: docs-kit too");
  assert.match(out.stdout, /govkit finds it by security-kit\.json/);
  assert.match(out.stdout, /not connected to govkit yet: qa-kit \(https:\/\/github\.com\/techsilon-oss\/qa-kit\), gh-runner-kit/);
  assert.doesNotMatch(out.stdout, /npx --no-install security-kit/, "no command to run for a kit that isn't set up");
  assert.deepEqual(snapshot(root), before, "reads only");
});

test("with security-kit.json: set up, with its version and its status command", () => {
  const root = makeRepo({ "security-kit.json": "{}", "node_modules/security-kit/package.json": JSON.stringify({ name: "security-kit", version: "0.1.0" }) });
  const s = kitState(kits.find((k) => k.id === "security-kit"), root);
  assert.equal(s.state, "set-up");
  assert.equal(s.version, "0.1.0");
  const text = renderList(listKits(root));
  assert.match(text, /set up here:\n(?:.*\n)*?\s+security-kit: configured \(security-kit\.json\), version 0\.1\.0: installed/);
  assert.match(text, /state: npx --no-install security-kit status --json {2}\(the kit's own code/);
  assert.doesNotMatch(offerPart(text), /security-kit/);
});

test("the version comes from package.json when security-kit isn't installed", () => {
  const root = makeRepo({ "security-kit.json": "{}", "package.json": JSON.stringify({ devDependencies: { "security-kit": "github:techsilon-oss/security-kit#v0.1.0" } }) });
  const [s] = listKits(root, kits, ["security-kit"]);
  assert.equal(s.version, "0.1.0");
  assert.match(s.source, /not installed/);
});

test("release-gate-kit is a copy (its module's state), qa-kit and gh-runner-kit are not connected", () => {
  const root = makeRepo({ "govkit.json": JSON.stringify({ guardrails: { "release-gate": { enabled: false, skippedReason: "CI only" } } }) });
  const byId = Object.fromEntries(listKits(root).map((s) => [s.id, s]));
  assert.equal(byId["release-gate-kit"].state, "copy");
  assert.equal(byId["release-gate-kit"].moduleState, "skipped: CI only");
  assert.equal(byId["qa-kit"].state, "not-connected");
  assert.equal(byId["gh-runner-kit"].state, "not-connected");
});

// ------------------------------------------------------------------ decline

test("decline records the no with its reason; the kit is then not offered, and the doctor lists it as skipped", () => {
  const root = makeRepo();
  const out = run(KITS, root, ["decline", "security-kit", "--reason", "secrets are scanned by the host"]);
  assert.equal(out.status, 0, out.stderr);
  const g = JSON.parse(readFileSync(join(root, "govkit.json"), "utf-8")).guardrails["security-kit"];
  assert.deepEqual(g, { enabled: false, skippedReason: "secrets are scanned by the host" });
  const list = run(KITS, root, ["list"]).stdout;
  assert.match(list, /Not wanted here: security-kit \(secrets are scanned by the host\)/);
  assert.doesNotMatch(offerPart(list), /security-kit/);
  const doctor = spawnSync(process.execPath, [DOCTOR, "--ci"], { cwd: root, encoding: "utf-8" });
  assert.equal(doctor.status, 0, doctor.stdout);
  assert.match(doctor.stdout, /security-kit — skipped: secrets are scanned by the host/);
});

test("decline refuses: no reason, a kit govkit doesn't offer, an unknown kit, no govkit.json", () => {
  const root = makeRepo();
  assert.throws(() => decline("security-kit", "  ", root), /a reason is required/);
  assert.throws(() => decline("qa-kit", "x", root), /not offered by govkit/);
  assert.throws(() => decline("nope-kit", "x", root), /unknown kit/);
  const bare = tmp("govkit-kits-bare-");
  assert.throws(() => decline("security-kit", "x", bare), /no govkit\.json/);
  assert.equal(run(KITS, root, ["decline", "security-kit"]).status, 1, "the CLI without --reason");
});

// ------------------------------------------------------------------ report, through a fake security-kit on PATH

test("all checks ok: one line", () => {
  const out = viaFakeKit(makeRepo({ "security-kit.json": "{}" }), JSON.stringify(status()));
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stdout.trim(), "security-kit 0.1.0: all checks ok");
});

test("a finding and a missing check: one line each, the count shown; a skipped check is not a finding", () => {
  const fixture = status({
    ok: false,
    checks: [
      { id: "secrets", state: "finding", reason: "possible secrets in src/config.ts", findings: 2 },
      { id: "sbom", state: "missing", reason: "no SBOM for the latest release", findings: 0 },
    ],
  });
  const out = viaFakeKit(makeRepo({ "security-kit.json": "{}" }), JSON.stringify(fixture));
  assert.equal(out.status, 0);
  assert.match(out.stdout, /^security-kit 0\.1\.0: 2 findings\n/);
  assert.match(out.stdout, /❌ security-kit: secrets — finding: possible secrets in src\/config\.ts \(2 found\)/);
  assert.match(out.stdout, /❌ security-kit: sbom — missing: no SBOM for the latest release\n?$/);

  const skipped = status({ checks: [status().checks[0], { id: "sbom", state: "skipped", reason: "no release yet", findings: 0 }] });
  const r = parseStatus("security-kit", JSON.stringify(skipped));
  assert.equal(r.ok, true);
  assert.equal(renderStatus(r), "security-kit 0.1.0: all checks ok (skipped: sbom, no release yet)");
});

test("malformed output is a clear finding, never a crash", () => {
  const root = makeRepo({ "security-kit.json": "{}" });
  for (const [text, said] of [
    ["{ not json", /status output is not JSON/],
    ["", /security-kit printed nothing\. Is it installed\?/],
    ["[1,2]", /not a JSON object/],
    [JSON.stringify(status({ kit: "docs-kit" })), /the status output is for "docs-kit", not security-kit/],
    [JSON.stringify(status({ checks: "secrets" })), /has no checks list/],
  ]) {
    const out = text ? viaFakeKit(root, text) : run(KITS, root, ["report", "security-kit"], "");
    assert.equal(out.status, 0, `exit 0 for ${JSON.stringify(text)}: ${out.stderr}`);
    assert.match(out.stdout, /security-kit: 1 finding/);
    assert.match(out.stdout, said);
    assert.equal(out.stderr, "", "no stack trace");
  }
});

test("contract edges: not configured, an unknown state, ok:false with no failing check, a check without an id", () => {
  const notConfigured = parseStatus("security-kit", JSON.stringify(status({ configured: false })));
  assert.equal(notConfigured.ok, false);
  assert.match(notConfigured.findings[0].reason, /not configured/);
  const unknown = parseStatus("security-kit", JSON.stringify(status({ checks: [{ id: "secrets", state: "maybe", reason: "", findings: 0 }] })));
  assert.match(unknown.findings[0].reason, /unknown state "maybe"/);
  const okFalse = parseStatus("security-kit", JSON.stringify(status({ ok: false })));
  assert.match(okFalse.findings[0].reason, /says ok: false/);
  const noId = parseStatus("security-kit", JSON.stringify(status({ checks: [{ state: "ok" }] })));
  assert.match(noId.findings[0].reason, /a check with no id/);
});

test("report --json gives the parsed result; --file reads a saved output", () => {
  const root = makeRepo();
  writeFileSync(join(root, "out.json"), JSON.stringify(status()));
  const out = run(KITS, root, ["report", "security-kit", "--json", "--file", "out.json"]);
  assert.deepEqual(JSON.parse(out.stdout), { kit: "security-kit", version: "0.1.0", configured: true, findings: [], skipped: [], ok: true });
  assert.equal(run(KITS, root, ["report", "qa-kit"]).status, 2, "only a kit with a status command");
});

// ------------------------------------------------------------------ the doctor script

test("no security-kit.json: the doctor prints nothing about security-kit", () => {
  const out = spawnSync(process.execPath, [DOCTOR, "--ci"], { cwd: makeRepo(), encoding: "utf-8" });
  assert.equal(out.status, 0, out.stdout);
  assert.doesNotMatch(out.stdout, /security-kit/);
});
