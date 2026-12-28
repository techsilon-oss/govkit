---
name: govkit-init
description: Scaffold the core project guardrails (branch flow, Local Release Gate CI-fallback, PROJECT-HUB + PRIORITY-ROADMAP, generic CLAUDE.md) into the current project. Use when starting a new project, or to add govkit guardrails to an existing one. Non-destructive — creates missing files, appends/merges into existing ones, never overwrites. `/govkit-init --upgrade` brings the files govkit owns up to the installed version, replacing each only on an explicit yes.
argument-hint: "[--skip <guardrail>]... | --upgrade | --adopt | tracker | agents | evidence-pack"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/adopt.mjs" plan*) Bash(node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/modules.mjs" notes*) Bash(node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/kits.mjs" list*) Bash(node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/tracker.mjs" labels*) Bash(node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/tracker.mjs" pins*)
---

# govkit-init — scaffold project guardrails

Scaffolds the **minimal tier** of guardrails into the current working directory. Bundled templates live in this skill's `templates/` directory — read them from there and write the resolved files into the user's repo (the current working directory).

**Principles:** non-destructive (never overwrite), idempotent (safe to re-run), report everything you did. Use only `git`, `gh`, `node`/`npm`. Do not run `npm install`, do not commit, and do not deploy — leave those to the user.

Work through these steps in order. **With `--upgrade`, skip to [Upgrade](#upgrade--govkit-init---upgrade) instead. With `--adopt`, skip to [Adopt](#adopt--govkit-init---adopt) instead.**

**A repo that already has its own guardrails** (its own release gate, a doc-sync or docs-audit script in another language, its own hooks, its own status docs, but no `govkit.json`): don't scaffold. A plain init skips only files with govkit's exact names, so it would add a second copy of each check. Suggest `--adopt` instead, and stop until the user chooses.

## Step 1 — Preflight

Run and report PASS / MISSING for each:

- `git rev-parse --is-inside-work-tree` — must be inside a git repo. If not, ask the user whether to run `git init`; if they decline, **stop**.
- `gh --version` then `gh auth status` — the GitHub CLI must be installed and authenticated (`/govkit-session` and the release gate's `--pr` need it). If missing/unauthed, **warn** (tell them to install `gh` / run `gh auth login`) but you may continue scaffolding — note it in the summary.
- `node --version` and `npm --version` — needed to run the release gate (via `tsx`). If missing, **warn** and continue.

Print a short preflight table before proceeding.

## Step 2 — Questions (ask once, with defaults)

Ask the user these four, showing defaults so "accept all" is one reply:

1. **Project name** — default: the current repo's folder name. → `{{PROJECT_NAME}}`
2. **Default working branch** — default: `dev`. → `{{DEFAULT_BRANCH}}`
3. **Package manager** — `npm` or `pnpm`. Default: the one `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/adopt.mjs" plan` reports. → `{{PACKAGE_MANAGER}}`, and with it `{{RUN}}` (`npm run` | `pnpm run`), `{{EXEC}}` (`npx` | `pnpm exec`) and `{{ARGS}}` (`-- ` with its trailing space | nothing: pnpm hands a `--` on to the script). yarn and bun aren't wired: use `npm` and say so. **In every step below, write the user's commands with this package manager.**
4. **Deploy target** — `vercel` | `netlify` | `none`, default `vercel`. → `{{DEPLOY_TARGET}}` (substitute the platform name; for `none`, substitute `your host`).

**Status docs.** govkit's standard is `docs/PROJECT-HUB.md` (status, decisions, session handoffs) and `docs/PRIORITY-ROADMAP.md` (what to work on next). The same `plan` output names the repo's own status docs, if it keeps any instead (for example `tasks/NEXT_PRIORITIES.md`). If it does, recommend moving their content into govkit's two docs, and say why: every repo then has the same layout, and later govkit releases fit it without extra settings. Ask once: "Move them into govkit's docs (recommended), or keep your own?" Default: move.

**Move** (the default):
1. Look for a decisions file too (for example `docs/DECISIONS.md`).
2. Show what goes where before writing: current status and decisions to the hub, open work and its order to the roadmap. Wait for a yes.
3. Write the two docs from the templates in Step 3, with that content in place of the placeholders. Keep each decision's date, wording and owner. Drop nothing: list what fits neither doc and ask.
4. List every link to the old files, and update them on a yes.
5. Ask before deleting an old file. Never delete one whose content is not all in the new docs. Never leave two docs that state the same status (STD-11).

**Keep** (only when the user chooses it):
- Don't write the hub, the roadmap or `docs/LESSONS.md`.
- In `govkit.json`, set `project.statusDocs` to them, `guardrails.trackers.expects` to `CLAUDE.md` plus them, and `guardrails["docs-sync-check"].bootstrapDocs` to them. Leave out `guardrails.trackers.handoffs` and `.lessons`.
- Render `{{CONTEXT}}` in the `CLAUDE.md` block as one line: `- Current status and what to work on next live in [`path`](path).`
- Each needs a `last checked YYYY-MM-DD` line near its top. Show the line and ask before adding it.

In every other case, render `{{CONTEXT}}` as the hub and roadmap lines in `package-manager.mjs` (`DEFAULT_CONTEXT`). `plan` refuses in a repo that has `govkit.json`: there, keep what that file records.

## Step 2b — Show what each module does, before the user says yes

Run `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/modules.mjs" notes` and show its output: for each module, what you get, what it changes outside the code, what it costs, how to undo it, and a link to its guide. The notes come from `module.json`, the one place they're kept, so show them as printed rather than paraphrasing.

Then ask **once**: "Install all of these, or skip some?" A skip needs a reason, which is recorded (Step 3b). `trackers` can't be skipped. A module marked **opt-in** is off unless the user chooses it: ask about each one separately, default no. For `tracker`, follow [The tracker module](#the-tracker-module-govkit-init-tracker), and record the answer either way. `supabase-account` is only offered where its `When:` condition holds. A module marked **detected** (`docs-kit`, `security-kit`) has nothing to install and isn't asked about: say whether its `When:` condition holds in this repo, and write nothing to `govkit.json` for it.

## Step 2c — Offer each companion kit once

Run `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/kits.mjs" list` and show its output. It comes from govkit's kit registry (`kits.json`) and reads only.

1. For each kit under "not set up here", ask once: "Set up <kit>?" Default no.
2. If the user says yes, give the kit's **Set up** line and its link. govkit does not install a kit: the kit's own setup does. govkit finds the kit by its file when the setup is done.
3. If the user says no, ask for the reason. After Step 3 has written `govkit.json`, record it: `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/kits.mjs" decline <kit> --reason "<reason>"`. It writes `guardrails["<kit>"]` as `enabled: false` with the reason, so the doctor reports a decision, not a gap, and the kit is not offered again.
4. Say the kits under "not connected to govkit yet" once, as information. Don't ask about them.

A kit under "Not wanted here" was declined before: don't offer it again.

## Step 3 — Scaffold (non-destructive)

For each template in this skill's `templates/` directory, substitute the `{{TOKENS}}` from Step 2, then write to the corresponding path in the user's repo. `{{SCAFFOLD_DATE}}` is today's date (`YYYY-MM-DD`): the trackers' `last checked` line, so `docs-sync-check` passes on day one. Apply these rules:

| Template | Target | Rule |
|---|---|---|
| `templates/CLAUDE.md` | `./CLAUDE.md` | If absent → create. If present → **append** the block between `<!-- govkit:start -->` and `<!-- govkit:end -->`, unless a `<!-- govkit:start -->` marker already exists (then skip). |
| `templates/docs/PROJECT-HUB.md` | `./docs/PROJECT-HUB.md` | Create if absent; else skip. Not when the user chose to keep the repo's own status docs (Step 2). |
| `templates/docs/PRIORITY-ROADMAP.md` | `./docs/PRIORITY-ROADMAP.md` | Create if absent; else skip. Not when the user chose to keep the repo's own status docs (Step 2). |
| `templates/docs/STANDARDS.md` | `./docs/STANDARDS.md` | Create if absent; else skip. govkit's default working standard. **Owned**: `--upgrade` keeps it current, so the repo doesn't edit it. Ask once whether the company or team has its own standard; if so, set `standards.house` in `govkit.json` to its path in the repo or its `https://` link. |
| `templates/docs/LESSONS.md` | `./docs/LESSONS.md` | Create if absent; else skip. Its path is `guardrails.trackers.lessons` in `govkit.json`: if the user doesn't want lessons, skip the file and leave that key out. |
| `templates/scripts/release-gate.ts` | `./scripts/release-gate.ts` | Create if absent; else skip. (Verbatim — no token substitution.) |
| `templates/release-gate.config.json` | `./release-gate.config.json` | Create if absent; else skip. |
| `templates/package-scripts.json` | `./package.json` | If `package.json` exists → **merge** its keys into `scripts` (skip keys already present). If absent → do NOT fabricate one; tell the user in the summary to add the scripts. |
| `templates/gitignore-snippet.txt` | `./.gitignore` | Ensure each line is present (append missing lines); create the file if absent. |
| `templates/gitattributes-snippet.txt` | `./.gitattributes` | Ensure each line is present; create if absent. **Required by the hook** — see below. |
| `templates/githooks/pre-push` | `./.githooks/pre-push` | Create if absent. **Commit mode `100755`** (`git update-index --chmod=+x`). Substitute the release branch. |
| `templates/githooks/install-hooks.sh` | `./.githooks/install-hooks.sh` | Create if absent; mode `100755`. |
| `templates/scripts/govkit-docsync.mjs` | `./scripts/govkit-docsync.mjs` | Create if absent; else skip. Verbatim. |
| `templates/scripts/govkit-adapters.mjs` | `./scripts/govkit-adapters.mjs` | **Always**, whatever is skipped: `docs-sync-check.mjs` and the status report import it. Create if absent; else skip. Verbatim. Keep it in the same folder as `docs-sync-check.mjs`. |
| `templates/scripts/docs-sync-check.mjs` | `./scripts/docs-sync-check.mjs` | Create if absent; else skip. Verbatim. |
| `templates/scripts/govkit-doctor.mjs` | `./scripts/govkit-doctor.mjs` | Create if absent; else skip. Verbatim. |
| `templates/scripts/release-version.mjs` | `./scripts/release-version.mjs` | Create if absent; else skip. Verbatim. |
| `templates/scripts/source-doc-map.example.json` | `./scripts/source-doc-map.json` | Create if absent. **Tell the user it is an example that gates nothing until edited.** |
| `templates/.github/workflows/govkit-docsync.yml` | `./.github/workflows/govkit-docsync.yml` | Create if absent; else skip. |
| `templates/scripts/supabase.mjs` | `./scripts/supabase.mjs` | **Only if the project uses Supabase** (a `supabase/` directory, or a `SUPABASE_` variable in `.env.example`). Create if absent; else skip. Verbatim. |
| `templates/supabase/projects.example.json` | `./supabase/projects.json` | Same condition. Create if absent. **Tell the user it is a placeholder and every Supabase command fails until it is filled in.** |
| `templates/govkit.json` | `./govkit.json` | Create if absent. Record `govkitVersion`, the branch names from Step 2, `project` (name and deploy target from Step 2), and each guardrail's enabled/skipped state. Substitute `{{GOVKIT_VERSION}}` with `version` from this plugin's `.claude-plugin/plugin.json` (two levels above this skill's base directory), never a remembered value: a literal in the template recorded 0.4.0 for every 0.5.x init. |

Notes:
- **Host and tracker (DEC-008).** `govkit.json` `host` (where the code and CI live) and `tracker` (where the work is recorded) choose the adapters in `scripts/govkit-adapters.mjs`. Both default to `github`, the only adapters built so far, so leave them out. Azure DevOps is planned (#69): don't offer it yet.
- Create parent directories (`docs/`, `scripts/`, `.githooks/`, `.github/workflows/`) as needed.
- The release gate runs via `tsx`; remind the user to `npm i -D tsx` (`pnpm add -D tsx`) (a per-project devDependency, not installed by this skill). The `.mjs` runners are **dependency-free** — Node built-ins and `git` only.
- **`.gitattributes` is not optional when the hook is installed.** A `pre-push` checked out with CRLF makes the kernel look for an interpreter named `sh\r`; exec fails and git treats a hook it could not run as no hook at all. The protection vanishes silently.
- **Activate the hook**, or the file is inert: the `prepare` script (`git config core.hooksPath .githooks || true`) does it on install. Say so in the summary — a committed hook that was never activated is the most common false sense of security here.

## Step 3b — Guardrails are ON by default; `--skip` records an opt-out

Install **every** guardrail unless explicitly skipped. `/govkit-init --skip doc-sync --skip pre-push-hook` omits those, and writes them into `govkit.json` as `enabled: false` with a `skippedReason`.

**Always ask for a reason when skipping**, and record it. This is the whole mechanism: an unexplained gap is indistinguishable from an oversight and will be treated as one. A recorded one is a decision `/govkit-doctor` will report as intentional forever.

Skippable names: `release-gate`, `ci`, `pre-push-hook`, `doc-sync`, `docs-sync-check`, `versioning`, `supabase-account`. `trackers` is not skippable — without it there is no project context for anything else to hang on.

**`supabase-account` is the one guardrail that is conditional rather than default-on.** It is meaningless in a project with no Supabase, and scaffolding it there is noise that teaches people to ignore the manifest. Install it when the repo shows a `supabase/` directory or a `SUPABASE_` variable; otherwise record it as `enabled: false` with the reason `project does not use Supabase`.

## Step 4 — Summary

Print a table: each target file → **created** / **appended** / **merged** / **skipped (reason)**. Then list next steps, **each with its guide's link**, pinned to the installed version: `https://github.com/techsilon-oss/govkit/blob/v<version>/docs/modules/<module>.md` (`<version>` from this plugin's `.claude-plugin/plugin.json`). The links below show which guide each step belongs to:

1. `npm i -D tsx` (`pnpm add -D tsx`)
2. Edit `release-gate.config.json` so its `checks` match this project's real CI jobs. (https://github.com/techsilon-oss/govkit/blob/v<version>/docs/modules/release-gate.md#set-up)
3. **If Supabase was scaffolded, edit `supabase/projects.json`.** It ships with `REPLACE_ME` placeholders and every `npm run supabase` command refuses to run until they are real. Then add a per-repo token: sign in as the account that owns the projects, generate one at `https://supabase.com/dashboard/account/tokens`, and put `SUPABASE_ACCESS_TOKEN=sbp_...` in the gitignored `.env`. Verify with `npm run supabase:whoami`. (https://github.com/techsilon-oss/govkit/blob/v<version>/docs/modules/supabase-account.md#set-up)
4. **Edit `scripts/source-doc-map.json`.** Shipped as an example, it maps nothing real and therefore **gates nothing.** An unedited registry is a guardrail in appearance only. (https://github.com/techsilon-oss/govkit/blob/v<version>/docs/modules/doc-sync.md#set-up)
5. Try them: `npm run release-gate`, `npm run docs:sync-check`, `node scripts/govkit-doctor.mjs`
6. **Baseline the version.** If the release branch has no `v*` tag yet, run `npm run release:tag` once to tag what is in production now; from then on `npm run release:status` reports drift. If the UI shows a build identifier, make it the commit SHA, not a commit count (https://github.com/techsilon-oss/govkit/blob/v<version>/docs/modules/versioning.md#set-up)
7. Fill in `docs/PROJECT-HUB.md` (status + first decisions) and `docs/PRIORITY-ROADMAP.md`. (https://github.com/techsilon-oss/govkit/blob/v<version>/docs/modules/trackers.md#set-up)
8. If `gh` was unauthed, run `gh auth login` so `/govkit-session` and `--pr` work.
9. **Verify the hook actually blocks** — presence is not proof (https://github.com/techsilon-oss/govkit/blob/v<version>/docs/modules/pre-push-hook.md#set-up):
   ```bash
   git config core.hooksPath                          # expect: .githooks
   NEW=$(git commit-tree "$(git rev-parse main^{tree})" -p main -m probe)
   git push --dry-run origin "$NEW:refs/heads/main"   # expect: blocked
   ```
   Do **not** verify with `git push --dry-run dev:main` — if the branches have diverged git rejects
   the ref as non-fast-forward *before* the hook runs, and a clean result reads as a pass when the
   hook never ran at all.
10. Set the merge strategy once, so it is never re-decided per PR:
   ```bash
   # long-lived working->release pair: MERGE COMMITS, and never auto-delete (the head branch is dev)
   gh api -X PATCH repos/<org>/<repo> -F allow_squash_merge=false \
     -f allow_merge_commit=true -F allow_rebase_merge=false -F delete_branch_on_merge=false
   ```
   Squashing a long-lived pair writes a new SHA with no ancestry link, so the release branch stops
   containing the working branch and every later PR replays already-merged commits.

## Step 5 — Idempotency (re-runs)

Re-running must not duplicate anything: the `CLAUDE.md` govkit block is skipped if its marker exists; existing files are skipped; `package.json` script keys already present are skipped; `.gitignore` lines already present are not re-added. Report these as "already present".

## Step 6 — Record what was written, then report conformance

Run `node "<this skill's base directory>/upgrade.mjs" record`. It writes the `files` map into `govkit.json`: for each file govkit owns, the release that wrote it and its hash. That is what lets a later `--upgrade` tell a file you edited from one that is merely old. It touches only `govkit.json`.

Then run `node scripts/govkit-doctor.mjs` and show the output. It compares `govkit.json` against what is on disk, so the summary reflects the repo rather than this skill's intentions.

## Upgrade — `/govkit-init --upgrade`

A plugin update reaches the skills and the session hook, never the files init copied into the repo, and a re-run of init skips files that exist. This is how a fix to an owned file reaches a repo that already ran init.

Owned files: `scripts/{docs-sync-check,govkit-docsync,govkit-doctor,release-version,supabase}.mjs`, `.githooks/{pre-push,install-hooks.sh}`, `.github/workflows/govkit-docsync.yml`, plus `scripts/release-gate.ts` (by vendored version) and the `govkit:start/end` block in `CLAUDE.md` (diff only). **Never touch anything else** — the trackers, `release-gate.config.json`, `source-doc-map.json`, `supabase/projects.json` are the project's own.

Every command below is `node "<this skill's base directory>/upgrade.mjs" …`, run from the repo root. It runs from the plugin, not from the repo, so it is always the installed version.

1. **`check`** and show the report. Each owned file is `current`, `outdated — matches <releases>` (identical to an older release), or `edited` (matches no release — a local change, or a formatter's rewrite). The match comes from hashing the file against every past release, so it works on repos initialised before the `files` map existed.
   - **Releases with their own steps.** When the report lists `docs/UPGRADING.md` sections ("This upgrade crosses releases with their own steps"), show those links first. Each one says what `--upgrade` can't do for that release.
2. **Clean tree first.** `apply` refuses when the working tree has uncommitted changes, and says why: every upgrade should be one reviewable, revertable change. Mixed with other edits, `git diff` no longer shows what the upgrade did, and reverting it would take the user's work with it. If it is dirty, stop here and ask them to commit or stash. `check`, `diff` and `save-diff` still run.
3. **Outdated files** — one at a time: show `diff <path>`, ask, and on yes (the default) collect it.
   - **`missing`**: a file this release added (0.17.0 adds `docs/STANDARDS.md`, govkit's default standard), or one deleted here. Say what it is, show `diff <path>`, default yes. If the user deleted it on purpose, say no.
   - **`rename pending`** (0.8.0 renamed `scripts/sdlc-docs.mjs` → `scripts/govkit-docsync.mjs` and the workflow file): the same, but say the old file will be deleted. For the runner, also show `diff package.json`. **package.json is the one file govkit edits that it does not own**: say so, and that only the listed scripts change. Default yes.
   - **`rename-edited`**: the old file matches no release. It is **never moved or deleted**. Run `save-diff <path>`, print the path, and tell the user to carry their change over and delete the old file themselves.
   - **`old … still present`**: the new file is in, the old one is left. Point it out; don't delete it.
   - **`package.json#scripts`** (0.16.0 removed the 0.8.0 aliases): show `diff package.json`. It removes each `sdlc-docs:*` script whose value is still exactly `npm run docsync:<name>`. Default yes. A script listed with ℹ️ was changed in the repo: it is kept; tell the user to rename or remove it.
   - If `check` says package.json must be edited **by hand**, don't apply the runner rename: list the scripts to change and stop there.
   - **`bootstrapDocs`**: when `check` offers it (the old default), show `diff govkit.json#bootstrapDocs`, default yes, and collect `govkit.json#bootstrapDocs`. A list the user changed is left alone; just say so.
   - **The CLAUDE.md block, `outdated — matches <releases>`**: it's unedited, identical to an older release's block rendered with this repo's values. Treat it like an outdated file: `diff CLAUDE.md`, **default yes**. (Left alone, an old block keeps naming renamed skills: `/sdlc status` after the aliases are removed.)
4. **Edited files, and a CLAUDE.md block that matches no release** — show `diff <path>` with a warning that replacing it discards the local change. The report lists the lines it would lose (the repo's lines the new template lacks), or says it loses nothing: repeat that list. **Default no.** On no, run `save-diff <path>` and print the path it returns (`.git/govkit/upgrade-<name>.diff`): the user can take only the lines they want, with `git apply --include` or by hand. It lives inside `.git`, so it is never committed.
5. **`apply <path>…`** with every yes from steps 3–4. It writes only those, keeps pre-push's own `PROTECTED_BRANCHES` line and the exec bit, and updates `govkit.json` (`files`, and `govkitVersion` once every owned file agrees on one release). If the report says `govkit.json` was reformatted, pass that on: its diff then shows more than the upgrade's own lines.
6. **`record`** if nothing was applied but `check` said `govkitVersion` is wrong (0.5.0 wrote 0.4.0) — it corrects that without touching any file.
7. **Biome.** If `check --json` reports `"biome": true`, offer to add the owned paths (and `govkit.json`) to `files.includes` in the Biome config, each as `!<path>`. On an init, offer the same after Step 3. The reason is the one in the next step.
8. **Prettier.** If `check --json` reports `"prettier": true`, offer to add the owned paths to `.prettierignore`. Otherwise the formatter rewrites them, every one reads as `edited`, and future upgrades default to no.
9. **The REVIEW list.** `check` lists the tracked files outside govkit's own that still name an old script or path, with file and line. The upgrade changes none of them. Show the list and say they are the user's to fix; `oldNames.ignore` in `govkit.json` keeps one on purpose.
   **After a release that renamed something, run `/govkit-doctor`.** It lists remaining references to old names (CI steps running `npm run sdlc-docs:*`, `/sdlc` in docs) with file and line. Then point at [docs/UPGRADING.md](../../docs/UPGRADING.md) for anything the upgrade can't do (the trackers' `last checked` line).
10. Tell the user to review `git diff` and commit it as one change (`chore(govkit): upgrade to <version>`). Do not commit for them. On Windows, if an applied hook was untracked, remind them to `git update-index --chmod=+x .githooks/<name>` after `git add`.

## Adopt — `/govkit-init --adopt`

For a repo that already has its own guardrails and no `govkit.json`. It writes **only `govkit.json`**: every check the repo already has stays the repo's own, and govkit records it as a decision. Every command below is `node "<this skill's base directory>/adopt.mjs" …`, run from the repo root.

1. **`plan`** and show the report. It refuses when `govkit.json` exists: then say to use `--upgrade`, and stop. For each guardrail it lists what the repo already has that does the same job, found by purpose, not by govkit's file names: for example `scripts/docs-sync-check.ts`, a husky hook, a docs-audit workflow, `release-please`. It also lists the status docs the trackers will point at, and the branches it read.
2. **Confirm each match with the user, one guardrail at a time.** A match is a guess. If the user says a match is wrong (the file does something else), note `--keep <guardrail>`: that guardrail stays on, and the doctor will report it as missing. If the user wants a guardrail off that nothing matched, note `--skip <guardrail>`.
3. **Check the branches** it read (`working` and `release`). If they're wrong, fix them in `govkit.json` after the write.
4. **`write`** with the notes from step 2. It writes `govkit.json` and nothing else: each found equivalent is `enabled: false` with a `skippedReason` naming the repo's own file, the trackers point at the repo's own status docs, Supabase is off when the repo doesn't use it, and an `adopted` entry records the date and version.
5. **Run `/govkit-doctor`.** Every adopted equivalent reads as "skipped by decision", with its reason.
6. **What govkit can add.** Run `/govkit-init --upgrade`: it lists govkit's files the repo doesn't have yet as `missing` (`scripts/govkit-doctor.mjs`, `docs/STANDARDS.md`). Offer each, **default no** here, because this repo has its own way of working. Don't add the `CLAUDE.md` block unless the user asks: show it next to the repo's own rules first, since it may repeat them.
7. Tell the user to review `govkit.json` and commit it: `chore(govkit): adopt govkit`. Don't commit for them. `.govkit/session.md`, if present, is unchanged, and so is its trust.

## The agents module (`/govkit-init agents`)

Opt-in, like the tracker ([guide](../../docs/modules/agents.md)). Show its note (`modules.mjs notes`) and ask once. On no: `guardrails.agents.enabled: false` with the user's reason. On yes:

1. **Instruction file.** Ask which file the agents read: `CLAUDE.md` (default) or `AGENTS.md`. For `AGENTS.md`: create it if absent (ask what goes in it; never move the govkit block, D-004), and add a line with only `@AGENTS.md` to `CLAUDE.md` on a yes. Write the choice to `guardrails.agents.instructionFile`.
2. **Limits.** Suggest `Bash(git push --force*)` and `Bash(git push -f*)`, and `Bash(npm publish*)` for a package. Ask which to declare. Write them to `guardrails.agents.deny`, and, on a yes, add any missing one to `permissions.deny` in `.claude/settings.json` (create the file with only that key if absent; never touch `settings.local.json`). Say why: `CLAUDE.md` asks, a permission rule enforces.
3. **Markers.** Show the default (`noreply@anthropic.com`, Claude Code's trailer) and ask whether the team uses other agents; add their `Co-authored-by` values to `guardrails.agents.markers.trailers`.
4. **Write** `templates/scripts/govkit-ai.mjs` to `./scripts/govkit-ai.mjs`, set `enabled: true`, and run `record` (Step 6) so `--upgrade` knows the file.
5. **Sensitive paths** (optional). Ask whether some paths need a second person's approval, always or only for AI-assisted changes. On yes: set `sensitivePaths: true`; write `templates/scripts/govkit-sensitive.mjs` and `templates/.github/workflows/govkit-sensitive-paths.yml`; copy `templates/scripts/sensitive-paths.example.json` to `scripts/sensitive-paths.json` (only if absent) and edit its rules with the user. Say that the check reads its rules from the base branch, so it starts once merged, and that requiring it is a branch-protection setting the user makes.
6. **Run the doctor** and show the agents line and any token findings. Token findings are advice: offer `tokens.accepted` with a reason for one the team keeps.

## The evidence-pack module (`/govkit-init evidence-pack`)

Opt-in ([guide](../../docs/modules/evidence-pack.md)). Show its note (`modules.mjs notes evidence-pack`) and ask once. On no: `guardrails.evidence-pack.enabled: false` with the user's reason. On yes:

1. **Controls.** Say that the default mapping cites NIST CSF 2.0, the FFIEC IT Handbook and NCUA 12 CFR 748, and that SOC 2, ISO/IEC 27001 and PCI DSS aren't shipped (their terms limit copying). Ask whether the team has its auditor's mapping; if so, set `guardrails.evidence-pack.controls` to that file's path.
2. **Write** `templates/scripts/govkit-evidence.mjs` and `templates/scripts/evidence-controls.json` to `./scripts/`, and `templates/scripts/govkit-ai.mjs` and `templates/scripts/govkit-adapters.mjs` if absent (the script imports both). Add `"govkit:evidence": "node scripts/govkit-evidence.mjs"` to `package.json` `scripts` (skip it if present), and the line `evidence/` to `.gitignore`. Set `enabled: true`, and run `record` (Step 6).
3. **Try it** on the latest tag, on a yes: `npm run govkit:evidence -- --check`. It reads GitHub with the user's `gh` login and writes nothing. Show the exceptions, and say that the pack reports them; it doesn't judge.

## The tracker module (`/govkit-init tracker`)

Opt-in: GitHub Issues as the source of truth, with labels, themed milestones and a pinned decision register. It runs from Step 2b on a new repo, or alone as `/govkit-init tracker` on an existing one; the doctor says "tracker — not decided" until it has an answer. Every command below runs from the repo root. **This flow writes to GitHub, so show each change and ask before making it.** Only `labels` and `pins` (both read-only) are pre-approved.

1. **Show the note:** `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/modules.mjs" notes tracker`. Ask: turn it on? On **no**, ask for the reason and run `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/tracker.mjs" decline --reason "<reason>"`. Done.
2. **Launch categories.** Ask: **"Is your product launched yet?"**
   - **No:** suggest `pre-launch`, `post-launch`, `idea`, `triage`, and ask what the launch is called ("public launch", "v1.0").
   - **Yes:** suggest `now`, `next`, `later`, `triage`.

   The user may rename any of them. Keep a triage category. Also ask for area labels (optional, e.g. `platform`, `experience`). Then:
   `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/tracker.mjs" enable --categories <a,b,c,d> --launch-event "<name>" --areas <x,y>`
3. **Labels:** `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/tracker.mjs" labels` lists only the labels this repo is **missing**; existing labels are never changed. A type label the repo already has under a GitHub default name (`documentation` for `docs`) counts as present, and the output says so. Show the list, ask, and on yes create each with `gh label create "<name>" --color <color> --description "<description>"`. Then record the repo's own names for those types: `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/tracker.mjs" record-aliases` (writes `guardrails.tracker.issues.labelAliases`).
4. **Decision register:** show `${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/templates/tracker/register.md` (its two table headings are read by the daily report: keep them). Ask, then:
   `gh issue create --title "<Project> — Decision Register" --body-file "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/templates/tracker/register.md"`, and record its number: `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/tracker.mjs" record-register <n>`.
5. **Pin it.** First `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/tracker.mjs" pins`. GitHub pins at most **3** issues per repo.
   - **A slot is free:** ask, then `gh issue pin <n>`.
   - **All 3 are used:** say so, and let the user choose: unpin one **themselves**, or leave the register unpinned (its number is recorded either way).

   **Never unpin an issue the user pinned.**
6. **Issue forms (optional):** ask. On yes, copy `${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/templates/tracker/issue-forms/*.yml` to `.github/ISSUE_TEMPLATE/` (create if absent; never overwrite). Tell the user: a form sets its type label, but **GitHub issue forms can't set a label from an answer**, so a new issue counts as "to triage" until someone adds its launch category.
7. **Daily status report?** Ask, default no. It's a GitHub Actions workflow that reports what happened since the last report: issues closed and opened, merged PRs, the register's owner actions and open decisions, the open-issue breakdown, milestones, code activity. About 1–2 Actions minutes a run. On yes:
   - **Delivery**, explained in one line each:
     - `github-issue` (default, **no key**): a comment on a pinned "Daily status" issue. GitHub's notification email delivers it to everyone watching the issue.
     - `resend`: a designed HTML email (plus plain text). It **needs a Resend API key**, stored only as a GitHub Actions secret (`gh secret set RESEND_API_KEY`, or Settings → Secrets and variables → Actions), never in a file.
   - **github-issue:** show the issue, ask, `gh issue create --title "Daily status" --body "govkit posts the daily status report here. Watch this issue to get it by email."`. Then run `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/tracker.mjs" pins` before pinning, with the same 3-slot rule: never unpin theirs.
   - **resend:**
     - **Say this before asking for the from-address:** without a verified domain, Resend sends only from `onboarding@resend.dev`, and only to the Resend account owner's own address. That's fine for a test, but sending to a team needs a domain verified in Resend.
     - Then ask for the from-address, the recipients and a test recipient, and the secret name (default `RESEND_API_KEY`).
     - The user adds the key **themselves**: never ask for it, print it, or put it in a file.
   - **Schedule:** a cron line in **UTC** (no daylight saving; GitHub can start scheduled runs hours late). Then ask about **quiet days**: skip the report when nothing happened (`--skip-quiet-days`)? Recommended for a weekly schedule or a quiet repo.
   - Write it all, including the two files (prompts): `node "${CLAUDE_PLUGIN_ROOT}/skills/govkit-init/tracker.mjs" report --delivery <…> --schedule "<cron>" [--issue <n>] [--work <branch> --release <branch>] [--from … --recipients a,b --test-recipient … --secret NAME] [--skip-quiet-days]`.
   - **Try it:** commit and push, then run it once in test mode: Actions → govkit daily report → Run workflow (`test_mode` on). For github-issue, that only writes the job summary; for resend, it emails the test recipient only.
8. **Next steps, with links** (https://github.com/techsilon-oss/govkit/blob/v<version>/docs/modules/tracker.md): the rules now in the CLAUDE.md block ("Work tracking"); `/govkit-session` reads the register at the start and closes issues in the `Completed:` / `Technical:` format; the daily report's guide is at https://github.com/techsilon-oss/govkit/blob/v<version>/docs/modules/tracker.md#daily-status-report.

## What this skill does NOT do

No `npm install`, no git commits, no deploys. No LAUNCH-READINESS / TESTING-STATUS / doc-frontmatter stamping / `docs-audit` / husky.

It does **not** scaffold `.github/workflows/ci.yml` — a CI workflow is stack-specific and a wrong one is worse than none. Tell the user to add one running the same checks as `release-gate.config.json`, and to **name the job to match the config's `ciJob` value** so the gate and CI describe the same thing.

It depends on nothing beyond `git` / `gh` / `node` / `npm` and its own bundled templates.

## Why the guardrail set looks like this

Earlier versions scaffolded the trackers and the release gate, and left doc-sync and the pre-push hook to a "full tier" that did not exist yet. Projects adopting govkit as their **only** source of guardrails were therefore **less protected than projects that ignored it** and kept their own copies — the opposite of the intent, and invisible because nothing errors when a guardrail is merely absent.

That is why guardrails are now ON by default, why skipping demands a recorded reason, and why `/govkit-doctor` exists at all.
