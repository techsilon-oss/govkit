// scripts/supabase.mjs: the account check (#51). A project-scoped token passes when it can read
// each project in projects.json; a token for another account fails, with or without the right to
// list the account. Recorded responses only.

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Refusal, loadManifest, quote, tokenFromEnv, verify, whoamiLines } from "../skills/govkit-init/templates/scripts/supabase.mjs";
import { tempDirs } from "./fixtures.mjs";

const tmp = tempDirs();

const manifest = { account: "a@x.test", organization: "org-a", projects: { dev: { ref: "devref", name: "app-dev" }, prod: { ref: "prodref", name: "app-prod" } } };
const expected = Object.entries(manifest.projects).map(([env, p]) => ({ env, ...p }));

/** A fake fetch: path → { status, body }; records the paths asked for. */
function fakeFetch(routes, calls = []) {
  return async (url) => {
    const path = url.replace("https://api.supabase.com/v1", "");
    calls.push(path);
    const r = routes[path] ?? { status: 404, body: { message: "not found" } };
    return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.body };
  };
}

const project = (ref, org = "org-a") => ({ status: 200, body: { ref, name: ref, status: "ACTIVE_HEALTHY", organization_id: org } });

test("a project-scoped token passes: each ref is read, the account is never listed", async () => {
  const calls = [];
  const fetchImpl = fakeFetch(
    { "/projects/devref": project("devref"), "/projects/prodref": project("prodref"), "/projects": { status: 403, body: { message: "Missing required permission(s): projects_read" } } },
    calls,
  );
  const r = await verify({ token: "t", manifest, expected, fetchImpl });
  assert.deepEqual([...r.live.keys()], ["devref", "prodref"]);
  assert.deepEqual(r.orgMismatch, []);
  assert.deepEqual(calls, ["/projects/devref", "/projects/prodref"]);
  const out = whoamiLines({ manifest, expected, ...r }).join("\n");
  assert.match(out, /dev\s+app-dev\s+devref\s+ACTIVE_HEALTHY/);
  assert.match(out, /Token verified/);
});

test("a token for another account fails; if it may list, the message shows what it can see", async () => {
  const fetchImpl = fakeFetch({
    "/projects/devref": { status: 403, body: {} },
    "/projects/prodref": { status: 404, body: {} },
    "/projects": { status: 200, body: [{ ref: "otherref", name: "other-app" }] },
  });
  await assert.rejects(verify({ token: "t", manifest, expected, fetchImpl }), (e) => {
    assert.ok(e instanceof Refusal);
    assert.match(e.message, /belongs to a different account/);
    assert.match(e.hint, /app-dev\s+\(devref\)[\s\S]*app-prod\s+\(prodref\)/);
    assert.match(e.hint, /other-app\s+\(otherref\)/);
    return true;
  });
});

test("a wrong project-scoped token that can't list still fails, and says it can't list", async () => {
  const fetchImpl = fakeFetch({ "/projects/devref": project("devref"), "/projects/prodref": { status: 403, body: {} }, "/projects": { status: 403, body: {} } });
  await assert.rejects(verify({ token: "t", manifest, expected, fetchImpl }), (e) => {
    assert.match(e.hint, /app-prod\s+\(prodref\)/);
    assert.doesNotMatch(e.hint, /app-dev\s+\(devref\)/);
    assert.match(e.hint, /not allowed to list/);
    return true;
  });
});

test("401 is a rejected token; a 5xx is an unreachable API", async () => {
  await assert.rejects(verify({ token: "t", manifest, expected, fetchImpl: fakeFetch({ "/projects/devref": { status: 401, body: {} } }) }), /rejected the token in \.env \(401\)/);
  await assert.rejects(verify({ token: "t", manifest, expected, fetchImpl: fakeFetch({ "/projects/devref": { status: 503, body: {} } }) }), /HTTP 503/);
});

test("a project in another organization passes with a warning line", async () => {
  const fetchImpl = fakeFetch({ "/projects/devref": project("devref"), "/projects/prodref": project("prodref", "org-b") });
  const r = await verify({ token: "t", manifest, expected, fetchImpl });
  assert.deepEqual(r.orgMismatch.map((p) => p.ref), ["prodref"]);
  assert.match(whoamiLines({ manifest, expected, ...r }).join("\n"), /prodref\) is in organization org-b, not org-a/);
});

test("placeholders and a missing projects.json refuse plainly; the token comes from env, then .env", () => {
  const root = tmp("govkit-supabase-");
  assert.throws(() => loadManifest(root), /projects\.json is missing/);
  mkdirSync(join(root, "supabase"));
  writeFileSync(join(root, "supabase/projects.json"), JSON.stringify({ projects: { dev: { ref: "REPLACE_ME_DEV_REF", name: "x" } } }));
  assert.throws(() => loadManifest(root), /placeholder values/);
  assert.equal(tokenFromEnv(root, {}), null);
  writeFileSync(join(root, ".env"), "OTHER=1\nSUPABASE_ACCESS_TOKEN=sbp_abc \n");
  assert.equal(tokenFromEnv(root, {}), "sbp_abc");
  assert.equal(tokenFromEnv(root, { SUPABASE_ACCESS_TOKEN: "sbp_env" }), "sbp_env");
});

test("arguments with shell syntax are quoted, never run", () => {
  assert.equal(quote("functions"), "functions");
  assert.equal(quote("a b"), '"a b"');
  assert.equal(quote("$(rm -rf /)"), '"\\$(rm -rf /)"');
});
