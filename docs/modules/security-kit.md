# Module: security-kit

The short version is this module's note in [`module.json`](../../module.json). This guide has the detail. **Detected:** govkit installs nothing for it. It is on in a repo that has `security-kit.json` at its root, and does nothing in a repo without one.

[security-kit](https://github.com/techsilon-oss/security-kit) is a separate kit. It owns the security checks: a check for secrets committed to the repo, and an SBOM (the list of every package) for each release. It works without govkit. This module shows security-kit's state in a repo that uses both. govkit builds no security check: a wrong result is fixed in security-kit. security-kit is pre-release.

## What you get
| Where | What it does |
|---|---|
| `/govkit-doctor` | Says security-kit is configured and which version the repo has. Runs `security-kit status --json` and reports each check in state `finding` or `missing` as a finding |
| `/govkit-session status` | One line for each check that is not ok, or `security-kit: all checks ok` |
| `/govkit-init` and `/govkit-doctor`, in a repo without `security-kit.json` | Name security-kit once, in the list of companion kits not set up. A no is recorded with its reason, and security-kit is not offered again |

**How govkit reads it.** security-kit prints its state as one JSON object:

```json
{ "kit": "security-kit", "version": "0.1.0", "configured": true,
  "checks": [{ "id": "secrets", "state": "ok", "reason": "no secrets found", "findings": 0 }],
  "ok": true }
```

Each check has a `state`: `ok`, `finding`, `missing` or `skipped`. govkit's reader, `skills/govkit-init/kits.mjs report security-kit`, reads that output and runs nothing. Output that it can't read (not JSON, the wrong kit, no checks list) is a finding. It never stops the doctor or the session.

**`security-kit status` is the repo's own security-kit**, run as `npx --no-install security-kit status --json`. That is code from the repo, so govkit never pre-approves it: the doctor and the session run it through the normal permission prompt.

A security-kit finding never fails `govkit-doctor --ci`. If a finding must block a merge, run security-kit in your own CI.

**The kit registry.** govkit keeps one list of the companion kits it knows: [`kits.json`](../../kits.json). Each kit has its repo, a one-line value, how govkit connects to it, the file that shows it is set up, and its status command. `node skills/govkit-init/kits.mjs list` shows each kit's state in a repo. A new kit with the same status contract is a new entry in that list.

## What it changes outside your repo
Nothing.

## Cost
Nothing. The status command takes the time security-kit needs to run its checks.

## Set up
1. Set up security-kit in the repo. Follow the steps in the [security-kit README](https://github.com/techsilon-oss/security-kit#readme).
2. Make sure that `security-kit.json` is at the repo root.
3. Run `/govkit-doctor`. It shows security-kit and its version.

There is nothing to set in `govkit.json`.

## Fix a finding

### "configured (security-kit.json), but not installed"
`security-kit.json` is there, but `node_modules/security-kit` isn't.
1. If `package.json` lists security-kit, run `npm install`.
2. If `package.json` doesn't list it, add it as the security-kit README says.

### A check in state `finding`
security-kit found a problem, for example a possible secret in a file. Read the check's reason. Fix it as the security-kit README says. Then run `/govkit-session status` again.

### A check in state `missing`
security-kit expected a result that isn't there, for example no SBOM for the latest release. Run the security-kit command that makes it, as its README says.

### "security-kit printed nothing" or "not JSON"
The status command did not run, or printed something else.
1. Run `npx --no-install security-kit status --json` in a terminal at the repo root.
2. If `npx` can't find security-kit, install it (see the first finding above).
3. If it prints an error, report it in security-kit's issues.

### "not configured"
security-kit says that it is not set up. Finish the set-up steps in the security-kit README.

## Undo
1. Open `govkit.json`.
2. Under `guardrails`, set `"security-kit": { "enabled": false, "skippedReason": "<why>" }`. Or run `node "<govkit plugin>/skills/govkit-init/kits.mjs" decline security-kit --reason "<why>"` from the repo root.

The doctor then lists security-kit as skipped, by decision, and the session shows nothing about it. Removing `security-kit.json` (leaving security-kit) turns it off too.
