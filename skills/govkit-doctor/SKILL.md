---
name: govkit-doctor
description: Report which govkit guardrails a project actually has, versus which it declares. Also `/govkit-doctor config` to show the current guardrail configuration. Use when adopting govkit into an existing repo, after upgrading govkit, or when a repo "has the standard" but keeps drifting.
argument-hint: "[config] [--ci] [--json]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/templates/scripts/govkit-doctor.mjs" *) Bash(node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/upgrade.mjs" check*) Bash(node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/kits.mjs" list*) Bash(node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/kits.mjs" report *) Bash(git config --get *) Bash(gh repo view *) Read Glob
---

# `/govkit-doctor` — is this project actually conformant?

> Every other guardrail checks the **code**. This one checks the **guardrails**.

## The failure it exists to catch

A project adopts govkit. govkit turns out not to ship some piece yet. The project ends up **less protected than before it adopted the standard** — and nobody notices, because nothing errors and adopting a standard *feels* like a completion.

That is not hypothetical. It is why this skill exists: a repo took "govkit is the single upstream" literally, deleted its local guardrail copies, and ran for weeks with no push protection on a branch that deployed to production — while repos that ignored the standard and kept their own copies stayed protected. **The most compliant repo was the least protected**, and no command existed that would have said so.

## Run it

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/templates/scripts/govkit-doctor.mjs"          # report
node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/templates/scripts/govkit-doctor.mjs" --ci     # exit 1 if any declared guardrail is missing
node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/templates/scripts/govkit-doctor.mjs" config   # show the current configuration
node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/templates/scripts/govkit-doctor.mjs" --json   # the result as JSON, for scripts (the evidence pack reads it)
```

Run it **exactly** in that form, from the repo root.

> **The skill runs the plugin's copy of the script, never the repo's.** In a repo you cloned, `scripts/` holds whatever its author wrote, and a skill's pre-approved command would run it without asking. The plugin's copy is the installed release, the same as the repo's or newer, so its report can be a little ahead of `npm run govkit:doctor` until you run `/govkit-init --upgrade`. CI and npm scripts keep running the repo's copy.

## What it reports

`govkit.json` is the **declared** state. The doctor compares it against what is on disk, and every guardrail lands in exactly one of three states:

| State | Meaning |
|---|---|
| ✅ **OK** | declared on, present and wired |
| ⏭️ **SKIPPED** | declared off, **with a recorded reason** — a decision |
| ❌ **MISSING** | declared on, absent — a finding |

**A guardrail is never silently absent.** It is either a decision or a finding. That distinction is the entire point: an unexplained gap is indistinguishable from an oversight, and gets treated as one.

It also flags **strays** — guardrails present on disk but absent from the manifest. Those are usually hand-installed copies that `govkit-init` will not maintain, which is how a fork starts.

## Are the installed files current?

Present is not current. A plugin update never reaches the files init copied into the repo, so a repo can show every guardrail ✅ while running scripts several fixes behind. After the script above, also run the plugin's checker — it ships with the plugin, so it knows releases the repo's own copy of the doctor does not:

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/upgrade.mjs" check
```

Report each owned file that is **outdated** (with the releases it matches), **edited** (matches no release) or **rename pending**, and a `govkitVersion` the files contradict. Then point at **`/govkit-init --upgrade`**. This is read-only; never apply from the doctor.

## docs-kit (when the repo uses it)

With `docs-kit.json` at the repo root, the script prints a **📚 docs-kit** line: configured, and the version the repo has, or "not installed" with the fix. Without that file it prints nothing, and you do nothing here. ([guide](../../docs/modules/docs-kit.md))

When it shows a version, run the layout check and report its result (errors, then warnings):

```bash
npx --no-install docs-kit check
```

That is the repo's own docs-kit, so it is **not pre-approved**: run it with the Bash tool and let the normal permission prompt ask. The doctor script never runs it. A failing check is reported, never "fixed" from the doctor, and never counts toward `--ci`: fixes go through docs-kit (`/docs-kit-reorg`, `docs-kit move`).

## security-kit (when the repo uses it)

With `security-kit.json` at the repo root, and `guardrails["security-kit"]` not off, report security-kit's state ([guide](../../docs/modules/security-kit.md)). Without that file, run nothing here.

1. Run `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/kits.mjs" list security-kit` from the repo root. It reads only. Report the line it prints: configured, and the version, or "not installed".
2. If it shows a version, run the kit's state through its reader:

   ```bash
   npx --no-install security-kit status --json | node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/kits.mjs" report security-kit
   ```

   `npx --no-install security-kit` is the repo's own security-kit, so it is **not pre-approved**: run the line with the Bash tool and let the normal permission prompt ask. `report` only reads what it is given.
3. Report each check in state `finding` or `missing` as a finding, with its reason. Output that `report` can't read is a finding too. A `skipped` check is a decision: say it, with its reason.

security-kit findings never count toward `--ci`: put `security-kit` in the repo's own CI if it should block. Fixes go through security-kit, never from the doctor.

## Companion kits not set up

Run `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/kits.mjs" list` from the repo root. It reads only, from govkit's kit registry (`kits.json`). Give its "not set up here" list once, at the end of the report, as information: one line for each kit, with its link. It is never a finding. A kit the repo declined shows as "Not wanted here", with the reason: don't offer it again. To record a no, the user runs `/govkit-init` (it asks for the reason).

## Old names (renamed in 0.8.0)

The script lists every reference to a name govkit renamed in 0.8.0, with file and line: `/sdlc` (now `/govkit-session`), `/sdlc-docs` (now `/govkit-docsync`), the `sdlc-docs:*` npm scripts (now `docsync:*`), `scripts/sdlc-docs.mjs` and `sdlc-docs.yml`. It searches `CLAUDE.md`, `docs/`, `.github/` and the git hooks; `CHANGELOG.md` is history and is skipped.

- **Report them, and say which matter most:** a line marked ❌ (a workflow, a git hook or a `package.json` script that runs an old name) no longer works since 0.16.0 removed the aliases, and fails `--ci`.
- A repo with **its own** `.claude/skills/sdlc/` (or `sdlc-docs/`) is not told about that skill name: its mentions are of its own skill, which is the reason govkit renamed.
- A reference kept on purpose goes in `govkit.json` → `"oldNames": { "ignore": ["path/glob/**", "file:line"] }`.
- A mention in a doc or in `CLAUDE.md` is a warning, never a failure. So is `/sdlc` or `/sdlc-docs` anywhere: the name may be the project's own.

## When no manifest exists

If there is no `govkit.json`, the project was never scaffolded (or the manifest was deleted). The script says so and stops. **You can still audit by inspection** — check for each of these and report what is missing:

| Guardrail | Look for |
|---|---|
| trackers | `CLAUDE.md`, `docs/PROJECT-HUB.md`, `docs/PRIORITY-ROADMAP.md` |
| release-gate | `scripts/release-gate.ts` + `release-gate.config.json` + a `release-gate` script |
| ci | `.github/workflows/ci.yml` |
| pre-push-hook | `.githooks/pre-push`, `.gitattributes`, `prepare` script, and `git config --get core.hooksPath` |
| doc-sync | `scripts/govkit-docsync.mjs`, `scripts/source-doc-map.json`, `.github/workflows/govkit-docsync.yml` |
| docs-sync-check | `scripts/docs-sync-check.mjs` + a `docs:sync-check` script |
| versioning | `scripts/release-version.mjs` + `release:status`/`release:bump`/`release:tag` scripts. Then run `npm run release:status`: a release-branch version with no tag is a finding. |
| supabase-account | `scripts/supabase.mjs` + `supabase/projects.json` + `supabase`/`supabase:whoami` scripts. Only expected in a project that uses Supabase. |

Then recommend `/govkit-init` to install the gaps. **Report; do not install without saying what you are about to change.**

## Two checks worth doing by hand

The doctor verifies files exist and scripts are wired. Two things it cannot see:

**1. Is the hook actually active?** A committed `.githooks/pre-push` does nothing until `core.hooksPath` points at it.

```bash
git config --get core.hooksPath      # expect: .githooks (read-only: never set config from this skill)
```

**1b. Is the Supabase binding real?** A `projects.json` full of `REPLACE_ME` placeholders looks installed and protects nothing:

```bash
npm run supabase:whoami        # names the account, or says exactly why it cannot
```

**2. Does the hook actually fire?** Presence is not proof. Verify with a commit that would fast-forward the release branch:

```bash
NEW=$(git commit-tree "$(git rev-parse main^{tree})" -p main -m probe)
git push --dry-run origin "$NEW:refs/heads/main"    # expect: blocked
```

> **Do not verify with `git push --dry-run <branch>:main`.** If the branches have diverged, git rejects the ref as non-fast-forward **before** the hook runs. A clean dry-run there is a hook that never ran, not a hook that passed — and it reads as a pass.
>
> **Do not check out a branch based on the release branch to test it either.** If that branch predates the hook, checking it out removes `.githooks/` from the working tree and the hook is genuinely gone. Both of these produced convincing false readings in practice.

## Versions for the vendored gate, hashes for govkit's own files

`release-gate` is vendored from `techsilon-oss/release-gate-kit`, and the manifest records the upstream **version**. It is compared by that version, not by bytes: govkit does not own the file, and its release history lives in another repo.

The files govkit **does** own are compared by hash, against every release govkit has shipped. A version number cannot do that job: it says what a file *should* be, not what it *is*, and a hand-copied fix or a local edit leaves the number unchanged.

The cost is formatters. A Prettier rewrite matches no release, so the file reads as **edited** — which is the honest answer, since it is not govkit's bytes any more, but it makes every upgrade default to "no". Line endings and pre-push's branch line are normalised before hashing, so neither counts. For the rest, `/govkit-init --upgrade` offers to add the owned files to `.prettierignore`.

## Related

- [`/govkit-init`](../govkit-init/SKILL.md) — installs guardrails; `--skip <name>` records an opt-out; `--upgrade` updates the files govkit owns
- [`/govkit-session`](../govkit-session/SKILL.md) — `status` runs the ground-truth check before reporting
