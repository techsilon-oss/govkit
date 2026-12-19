#!/usr/bin/env node
/**
 * kits — the companion kits govkit knows, and their state in this repo (#65).
 *
 * The registry is kits.json at the plugin root, kept once. /govkit-init offers each detected kit
 * that is not set up, once; /govkit-doctor lists the kits; /govkit-session shows the state of a
 * kit that has a status command. A new kit is a new entry in kits.json, not new code here.
 *
 * This script never runs a kit. A kit's status command is the repo's own code, so a skill runs it
 * through the normal permission prompt and pipes its output to `report`, which only reads.
 *
 * Dependency-free: Node built-ins only. Only `decline` writes, and only govkit.json.
 *
 * Usage (from the repo root):
 *   node kits.mjs list [--json] [<id>...]           # each kit and its state here (reads only)
 *   node kits.mjs report <id> [--json] [--file <f>]  # read the kit's status JSON (stdin or --file) and show it
 *   node kits.mjs decline <id> --reason "<why>"     # record "not wanted" in govkit.json
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url);
export const PLUGIN_ROOT = resolve(dirname(SELF), "..", "..");
export const CHECK_STATES = ["ok", "finding", "missing", "skipped"];

export function loadKits(root = PLUGIN_ROOT) {
  return JSON.parse(readFileSync(join(root, "kits.json"), "utf-8")).kits;
}

const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, "utf-8"));
  } catch {
    return null;
  }
};

/** The kit's version in this repo: the installed package first, then the dependency spec. */
export function kitVersion(root, pkgName) {
  if (!pkgName) return { version: null, source: null };
  const v = readJson(join(root, "node_modules", pkgName, "package.json"))?.version;
  if (v) return { version: v, source: `installed (node_modules/${pkgName})` };
  const pkg = readJson(join(root, "package.json"));
  const spec = pkg?.devDependencies?.[pkgName] ?? pkg?.dependencies?.[pkgName];
  if (spec) return { version: spec.match(/\d+\.\d+\.\d+/)?.[0] ?? spec, source: `package.json (${spec}), not installed` };
  return { version: null, source: "not installed" };
}

/**
 * One kit's state in the repo at root:
 *   set-up         its detect file is there (and govkit.json doesn't turn it off)
 *   off            govkit.json guardrails[<id or module>] has enabled:false: a decision, with its reason
 *   not-set-up     a detected kit without its file: offer it once
 *   copy           govkit installs a copy of it as a module
 *   not-connected  govkit doesn't report on it yet
 */
export function kitState(kit, root = process.cwd()) {
  const guardrails = readJson(join(root, "govkit.json"))?.guardrails ?? {};
  const base = { id: kit.id, repo: kit.repo, youGet: kit.youGet, connection: kit.connection, setUp: kit.setUp };
  if (kit.connection === "copy") {
    const g = guardrails[kit.module];
    const module = !g ? "not in govkit.json" : g.enabled === false ? `skipped: ${g.skippedReason ?? "no reason recorded"}` : "on";
    return { ...base, state: "copy", module: kit.module, moduleState: module };
  }
  if (kit.connection !== "detected") return { ...base, state: "not-connected" };
  const g = guardrails[kit.module ?? kit.id] ?? guardrails[kit.id];
  if (g?.enabled === false) return { ...base, state: "off", reason: g.skippedReason ?? "no reason recorded" };
  if (!existsSync(join(root, kit.detect))) return { ...base, state: "not-set-up", detect: kit.detect };
  return { ...base, state: "set-up", detect: kit.detect, status: kit.status, check: kit.check, ...kitVersion(root, kit.package) };
}

export function listKits(root = process.cwd(), kits = loadKits(), ids = []) {
  const chosen = ids.length ? kits.filter((k) => ids.includes(k.id)) : kits;
  return chosen.map((k) => kitState(k, root));
}

export function renderList(states) {
  const out = [];
  const group = (state) => states.filter((s) => s.state === state);
  const setUp = group("set-up");
  if (setUp.length) {
    out.push("Companion kits set up here:");
    for (const s of setUp) {
      out.push(`  ${s.id}: configured (${s.detect}), version ${s.version ?? "unknown"}${s.source ? `: ${s.source}` : ""}`);
      if (s.status) out.push(`    state: ${s.status}  (the kit's own code: run it through the permission prompt)`);
      if (s.check) out.push(`    check: ${s.check}  (the kit's own code: run it through the permission prompt)`);
    }
  }
  const offer = group("not-set-up");
  if (offer.length) {
    out.push("Companion kits not set up here (offer each one once; a no is recorded with its reason):");
    for (const s of offer) out.push(`  ${s.id}: ${s.youGet}\n    ${s.repo}\n    Set up: ${s.setUp} govkit finds it by ${s.detect}.`);
  }
  for (const s of group("off")) out.push(`Not wanted here: ${s.id} (${s.reason})`);
  for (const s of group("copy")) out.push(`A copy inside govkit: ${s.id}, as the ${s.module} module (${s.moduleState})`);
  const later = group("not-connected");
  if (later.length) out.push(`Also in the kit family, not connected to govkit yet: ${later.map((s) => `${s.id} (${s.repo})`).join(", ")}`);
  return out.join("\n");
}

// ------------------------------------------------------------------ a kit's status output

/**
 * Read a kit's `status --json` output. Never throws: output that doesn't follow the contract is a
 * finding, said in plain words. The contract:
 *   { kit, version, configured, checks: [{ id, state: ok|finding|missing|skipped, reason, findings }], ok }
 */
export function parseStatus(id, text) {
  const fail = (why) => ({ kit: id, error: why, findings: [{ check: null, state: "finding", reason: why }], skipped: [], ok: false });
  if (typeof text !== "string" || text.trim() === "") return fail(`${id} printed nothing. Is it installed? (npm install)`);
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return fail(`${id}'s status output is not JSON (${err.message.split("\n")[0]})`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return fail(`${id}'s status output is not a JSON object`);
  if (data.kit !== id) return fail(`the status output is for ${JSON.stringify(data.kit)}, not ${id}`);
  if (!Array.isArray(data.checks)) return fail(`${id}'s status output has no checks list`);
  const findings = [];
  const skipped = [];
  if (data.configured !== true) findings.push({ check: null, state: "finding", reason: `${id} says it is not configured (configured: ${JSON.stringify(data.configured)})` });
  for (const c of data.checks) {
    const name = c && typeof c.id === "string" && c.id ? c.id : null;
    if (!name) {
      findings.push({ check: null, state: "finding", reason: "a check with no id" });
      continue;
    }
    const reason = typeof c.reason === "string" && c.reason ? c.reason : "no reason given";
    const count = Number.isFinite(c.findings) ? c.findings : null;
    if (!CHECK_STATES.includes(c.state)) findings.push({ check: name, state: "finding", reason: `unknown state ${JSON.stringify(c.state)}` });
    else if (c.state === "finding" || c.state === "missing") findings.push({ check: name, state: c.state, reason, count });
    else if (c.state === "skipped") skipped.push({ check: name, reason });
  }
  if (data.ok === false && findings.length === 0) findings.push({ check: null, state: "finding", reason: `${id} says ok: false, with no check in finding or missing` });
  return {
    kit: id,
    version: typeof data.version === "string" ? data.version : null,
    configured: data.configured === true,
    findings,
    skipped,
    ok: findings.length === 0,
  };
}

export function renderStatus(r) {
  const head = `${r.kit}${r.version ? ` ${r.version}` : ""}`;
  const skippedNote = r.skipped.length ? ` (skipped: ${r.skipped.map((s) => `${s.check}, ${s.reason}`).join("; ")})` : "";
  if (r.ok) return `${head}: all checks ok${skippedNote}`;
  const lines = r.findings.map((f) => {
    const what = f.check ? `${f.check} — ${f.state}` : f.state;
    return `  ❌ ${r.kit}: ${what}: ${f.reason}${f.count ? ` (${f.count} found)` : ""}`;
  });
  return [`${head}: ${r.findings.length} finding${r.findings.length === 1 ? "" : "s"}${skippedNote}`, ...lines].join("\n");
}

// ------------------------------------------------------------------ record a "no"

/** Record that the repo doesn't want a detected kit: guardrails[<module>] enabled:false, with the reason. */
export function decline(id, reason, root = process.cwd(), kits = loadKits()) {
  const kit = kits.find((k) => k.id === id);
  if (!kit) throw new Error(`unknown kit ${id}; known: ${kits.map((k) => k.id).join(", ")}`);
  if (kit.connection !== "detected") throw new Error(`${id} is not offered by govkit (connection: ${kit.connection}), so there is nothing to decline`);
  if (typeof reason !== "string" || !reason.trim()) throw new Error("a reason is required: an unexplained gap reads as an oversight");
  const path = join(root, "govkit.json");
  if (!existsSync(path)) throw new Error("no govkit.json here: run /govkit-init first, then record the decline");
  const text = readFileSync(path, "utf-8");
  const manifest = JSON.parse(text);
  manifest.guardrails ??= {};
  const key = kit.module ?? kit.id;
  manifest.guardrails[key] = { ...(manifest.guardrails[key] ?? {}), enabled: false, skippedReason: reason.trim() };
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
  return key;
}

// ------------------------------------------------------------------ CLI

function readStdin() {
  try {
    return readFileSync(0, "utf-8");
  } catch {
    return "";
  }
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  const [cmd, ...rest] = process.argv.slice(2);
  const json = rest.includes("--json");
  const flag = (name) => {
    const i = rest.indexOf(name);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  const positional = rest.filter((a, i) => !a.startsWith("--") && !["--file", "--reason"].includes(rest[i - 1]));
  const kits = loadKits();
  const unknown = positional.filter((id) => !kits.some((k) => k.id === id));
  if (cmd === "list") {
    if (unknown.length) {
      console.error(`unknown kit(s): ${unknown.join(", ")}; known: ${kits.map((k) => k.id).join(", ")}`);
      process.exit(1);
    }
    const states = listKits(process.cwd(), kits, positional);
    console.log(json ? JSON.stringify(states, null, 2) : renderList(states));
  } else if (cmd === "report") {
    const [id] = positional;
    const kit = kits.find((k) => k.id === id);
    if (!kit || !kit.status) {
      console.error(`usage: kits.mjs report <id>; kits with a status command: ${kits.filter((k) => k.status).map((k) => k.id).join(", ")}`);
      process.exit(2);
    }
    const file = flag("--file");
    let text;
    try {
      text = file ? readFileSync(file, "utf-8") : readStdin();
    } catch (err) {
      text = "";
      console.error(`could not read ${file}: ${err.message}`);
    }
    const r = parseStatus(id, text);
    console.log(json ? JSON.stringify(r, null, 2) : renderStatus(r));
  } else if (cmd === "decline") {
    try {
      const key = decline(positional[0], flag("--reason"));
      console.log(`Recorded in govkit.json: guardrails["${key}"] is off, with the reason. /govkit-doctor lists it as skipped, by decision.`);
    } catch (err) {
      console.error(err.message);
      process.exit(1);
    }
  } else {
    console.error('usage: kits.mjs list [--json] [<id>...] | report <id> [--json] [--file <f>] | decline <id> --reason "<why>"');
    process.exit(2);
  }
}
