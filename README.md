# govkit

A **Claude Code plugin** that scaffolds the core build/deploy guardrails into any project in one command — `/govkit-init`. It gives you a consistent governance spine (branch flow, a CI-fallback **Local Release Gate**, `PROJECT-HUB`/`PRIORITY-ROADMAP`, a generic `/govkit-session`) without copy-pasting between repos.

Decoupled and self-contained: it depends on nothing beyond `git`, the `gh` CLI, and Node/npm.

## Quick start

```bash
claude plugin install govkit --marketplace techsilon-oss/govkit   # once per machine
```

Then, in Claude Code, from your project's root: **`/govkit-init`** to scaffold the guardrails, and **`/govkit-session status`** at the start of each session. Questions: **`/govkit-help`**.
---

## Where govkit sits — read this before changing anything

Three repos, one methodology, **strictly one-way dependencies**. govkit is the middle layer.

```
  release-gate-kit          ONE capability, standalone
  techsilon-oss (public)    The local CI-fallback gate, and nothing else.
         ▲                  Deliberately its own repo so it can be dropped into ANY
         │ vendored by      project, in any stack, with zero governance buy-in.
         │
  govkit                    THE TRANSFERABLE SPINE  ← you are here
  techsilon-oss (public)    Skills (/govkit-init, /govkit-session, /govkit-doctor), guardrail
         ▲                  templates, tracker convention. Product-agnostic: nothing
         │ consumed by      here names a company, a client, or a stack.
         │
  dev-standards             THE HOUSE LAYER
  techsilon-apps (private)  TechSilon's delta on top: stack runbooks (Supabase, Vercel,
         ▲                  Resend, Cloudflare), the user CLAUDE.md profile, the
         │ applied to       guardrails cheatsheet. CONSUMES govkit, never competes.
         │
  consumer repos            The actual products.
  (your projects)           Install the govkit plugin per machine, scaffold guardrails
                            per repo, follow dev-standards for house specifics.
```

**Nothing upstream ever references a consumer.** Context flows down only.

### Where do I file a change?

| The change is… | Goes in |
|---|---|
| A bug or feature in the release gate itself | **release-gate-kit** — then re-vendor into govkit |
| A guardrail, skill, or scaffolding rule that any project would want | **govkit** |
| TechSilon-specific: a stack runbook, house convention, the user profile | **dev-standards** |
| True only of one product | **that project's own repo** |

Ask "would a stranger's project want this?" — if yes it belongs here or in release-gate-kit, not in the house layer.

### Why release-gate-kit is separate rather than folded in

So the gate can be used **on its own**. It solves one problem — reproducing CI checks locally when Actions can't run — and that problem exists for people who want nothing to do with a governance spine. Folding it into govkit would force adopting the whole methodology to get one script.

govkit **vendors** a copy so `/govkit-init` works offline and in one step. release-gate-kit stays canonical: fix bugs there, then re-vendor. `/govkit-doctor` reports the vendored version.

---

---

## Prerequisites (per machine)

- **Claude Code** (govkit is a plugin).
- **git**.
- **GitHub CLI (`gh`)**, authenticated: `gh auth login`. (Used by `/govkit-session` and the release gate's `--pr`.)
- **Node + npm**. The release gate runs via `tsx`, which is added **per project** as a devDependency (`npm i -D tsx`) — not a machine-global tool.

govkit does **not** require the `superpowers` plugin (optional companion), any other plugin, MCP servers, or Python. It ships one Claude Code hook of its own (see *The session hook*); it does nothing in a repo without `govkit.json`.

## Install / enable

govkit is used **from within Claude Code**, after a one-time per-machine install:

```bash
claude plugin marketplace add techsilon-oss/govkit
claude plugin install govkit
```

Restart Claude Code if the skills don't appear immediately. Once installed, `/govkit-init` and `/govkit-session` are available in every project on that machine.

## Usage — new project

```bash
mkdir my-app && cd my-app && git init
# in Claude Code, from this directory:
/govkit-init
# answer ~4 prompts (project name, working branch, package manager, deploy target)
npm i -D tsx          # the release gate runs on tsx
npm run release-gate  # try it
```

`/govkit-init` creates: `CLAUDE.md`, `docs/PROJECT-HUB.md`, `docs/PRIORITY-ROADMAP.md`, `scripts/release-gate.ts`, `release-gate.config.json`, and `.gitignore` entries. Then edit `release-gate.config.json` so its `checks` match your real CI jobs.

## Usage — existing project

```bash
# in Claude Code, from the project root:
/govkit-init
```

It is **non-destructive**:
- Missing files are **created**.
- An existing `CLAUDE.md` gets a govkit guardrails block **appended** (between `<!-- govkit:start -->`/`<!-- govkit:end -->` markers) — your content is untouched.
- An existing `package.json` gets the `release-gate` scripts **merged** in (existing keys preserved).
- `.gitignore` gets any missing lines appended.

It prints a created/appended/merged/skipped summary, and **re-running is safe** (idempotent — it detects the markers/keys and skips). Review the summary, then `npm i -D tsx` and edit `release-gate.config.json`.

## Upgrading

A plugin update reaches the skills and the session hook straight away. It does **not** reach the files `/govkit-init` copied into each repo (the scripts, the hooks, the doc-sync workflow), and re-running init skips files that exist. To bring those up to date, from the project root, on a clean working tree:

```bash
# in Claude Code, after updating the plugin:
/govkit-init --upgrade
```

It hashes each owned file against every govkit release and reports it as **current**, **outdated** (identical to an older release; safe to replace) or **edited** (matches no release). For each one it shows the diff and replaces it only on your yes, defaulting to no for edited files and for a `CLAUDE.md` govkit block you changed (an unedited block from an older release is offered like any outdated file). When you decline, it saves that diff to `.git/govkit/upgrade-<name>.diff` so you can take only the lines you want. Then review `git diff` and commit the upgrade as one change.

A release that renames something also moves the file, and tells you what else changes. **Upgrading to 0.8.0 renames `/sdlc` and `/sdlc-docs`: follow [docs/UPGRADING.md](docs/UPGRADING.md).**

`/govkit-doctor` reports outdated files too. Both run from the plugin, so they know about releases newer than the repo's own scripts. Works on repos initialised by any release from 0.2.0 on, with no manual steps first. A 0.1.0 repo has no `govkit.json`: run `/govkit-init` first.

**Running govkit's files from somewhere else?** Map each owned path to where the file is, in `govkit.json` `paths` (for example `"scripts/docs-sync-check.mjs": "tools/docs-sync-check.mjs"`). The doctor, `--upgrade` and the doc-sync workflow all look there. A value must stay inside the repo: absolute paths, `..` that climbs out, and symlinks that leave are refused. Whether or not you use `paths`, `--upgrade` writes only regular files: an owned file that is a symlink, or sits in a symlinked directory, is refused. govkit itself uses this to run its guardrails straight from its templates.

**Files that need each other.** From 0.14.0, `scripts/docs-sync-check.mjs` and the status report import `scripts/govkit-adapters.mjs`. `--upgrade` offers them together and refuses to write one without the other, or to `paths` them into places where the import can't find the adapters.

## Where your code and work live

govkit's scripts ask for facts ("the default branch", "the open work items") and post the status report through **adapters**, in `scripts/govkit-adapters.mjs`. Two settings in `govkit.json` choose them (DEC-008):

| Setting | Means | Values |
|---|---|---|
| `host` | Where the code and CI live | `github` (default) · `azure-devops` (planned, #69) |
| `tracker` | Where the work is recorded | `github` (default) · `azure-boards` (planned, #69) |

Leave both out to use GitHub, as every repo did before 0.14.0. A value that is planned but not built yet makes the ground truth show "unknown" and the status report stop with a plain message; `/govkit-doctor` reports it. Jira, as a business-facing view on top of any tracker, is #15.

## What it scaffolds

**All modules are installed by default**, and `/govkit-init` shows each one's note before you say yes. Excluding one takes `--skip <name>` and a recorded reason, so a gap is always a decision you can point at — never an oversight.

<!-- modules:start: generated from module.json by tools/build-module-table.mjs; do not edit by hand -->
| Module | You get | Changes outside your code | Costs | Default |
|---|---|---|---|---|
| [`trackers`](docs/modules/trackers.md) | A CLAUDE.md block with the branch flow and merge rules, a project hub for status, decisions and session handoffs, and a priority roadmap. Every other guardrail hangs off these. | Nothing. | Nothing. | on (required) |
| [`release-gate`](docs/modules/release-gate.md) | Your CI checks, run on your machine with a PASS/FAIL scorecard, for when GitHub Actions can't run (minutes used up, an outage). With --pr it posts the evidence to the PR. | With --pr only: one comment on the pull request. | Nothing to run; it needs tsx as a dev dependency (npm i -D tsx). | on (skippable) |
| [`ci`](docs/modules/ci.md) | A check that your repo has a CI workflow running the same checks as the release gate. govkit does not write it: a CI workflow is specific to your stack, and a wrong one is worse than none. | Nothing from govkit. Your workflow uses GitHub Actions minutes. | Your CI's Actions minutes (free on public repos; 2,000 a month on the Free plan for private ones). | on (skippable) |
| [`pre-push-hook`](docs/modules/pre-push-hook.md) | A git hook that refuses a push straight to the release branch, and prints the gh pr create command to use instead. On a private repo under GitHub's Free plan, it's the only enforcement there is. | git config core.hooksPath in each clone (set by npm run prepare). Nothing on GitHub. | Nothing. | on (skippable) |
| [`doc-sync`](docs/modules/doc-sync.md) | On every PR, a check that code which changed came with its mapped doc. It warns on a PR to the working branch, and gates a PR to the release branch. You decide the pairs in scripts/source-doc-map.json. | A GitHub Actions workflow, which posts or updates one comment on each PR. | About 10 seconds of Actions minutes per PR. | on (skippable) |
| [`docs-sync-check`](docs/modules/docs-sync-check.md) | At the start of a session, the facts from git and GitHub (branches, tags, CI, issues) next to what the trackers claim, and a warning when a tracker is older than the code. The plugin's session hook uses the same rule. | Nothing. It reads git and, if available, gh. | Nothing. | on (skippable) |
| [`versioning`](docs/modules/versioning.md) | release:bump as the release PR's last commit, release:tag after the merge, and release:status to report a release with no tag or one shipped without a bump. | release:tag pushes a v<version> tag to GitHub, when you run it. | Nothing. | on (skippable) |
| [`supabase-account`](docs/modules/supabase-account.md) | npm run supabase runs the Supabase CLI with this repo's own token and refuses to run unless that token can see this repo's projects. A machine with several Supabase accounts can't apply a migration to the wrong one. | Nothing beyond what your Supabase commands do. The token lives in your .env, which is not committed. | Nothing. | on (skippable) |
| [`tracker`](docs/modules/tracker.md) | Your user stories, bugs and ideas kept as GitHub issues: standard labels (type, area, launch category, status), themed milestones, one pinned decision register for what only the owners can decide, and a closing format the session uses. Optionally, a daily (or weekly) status report delivered to the team. | On GitHub: it creates the labels you are missing and one pinned issue (the decision register), each only after you say yes; with the report, one more pinned issue it comments on. It never changes or removes existing labels or pins. | Nothing for issue tracking. The status report uses about 1-2 GitHub Actions minutes a run. No key = GitHub's notification email; a mail-provider key = a designed HTML email. | opt-in |
| [`docs-kit`](docs/modules/docs-kit.md) | /govkit-doctor says docs-kit is configured, its version, and the result of docs-kit check. /govkit-session status lists the pins waiting in docs/notes/ and the how-tos past their last_checked limit; /govkit-session close runs docs-kit check and asks whether anything from the session should be pinned. govkit builds nothing about docs layout: that is docs-kit's. | Nothing. | Nothing. docs-kit check is the repo's own docs-kit, so the session asks before running it. | detected |
<!-- modules:end -->

Each module's guide (linked in the first column) has its setup, how to fix what the doctor reports, and how to undo it. Every module's choices are recorded in **`govkit.json`**: what's installed, and what was skipped and why.

Plus the skills `/govkit-init`, `/govkit-session`, `/govkit-docsync` and `/govkit-doctor` (from the plugin, not copied per repo).

The `.mjs` runners are **dependency-free** — Node built-ins and `git` only, no install step.

## Two checks, two different questions

[`doc-sync`](docs/modules/doc-sync.md) asks *"did code change without its doc?"*, a diff question answered per PR. [`docs-sync-check`](docs/modules/docs-sync-check.md) asks *"do the trackers still match the repo?"*, which involves no diff at all. Neither replaces the other; each guide says why.

## The session hook

`docs-sync-check` finds a stale tracker only when someone runs it, which in practice is the **next** session's status read. The session that caused the drift (it merged a PR, then ended without the `/govkit-session` session close) is gone by then. This happened again and again in every govkit repo.

So the plugin ships a Claude Code hook (`hooks/hooks.json` → `hooks/docs-freshness.mjs`) that watches the moment drift starts:

- **Session start:** records where the working branch is, locally and on `origin`. If a tracker is already stale, it tells the session before any work starts.
- **Stop:** if the working branch gained code commits during this session (a local commit, or a PR merged on GitHub) and **no tracker changed**, it blocks the stop **once** for that state and says why. Claude then does the session close, or says that more work follows. Feature-branch commits do not count, so work in progress is not nagged.

It comes with the plugin, so a plugin update reaches every repo on the machine at once; nothing is copied per repo. It is a silent no-op without `govkit.json`. Opt out per repo with `"sessionHook": false` under `guardrails["docs-sync-check"]` in `govkit.json`. State lives in `.git/govkit/` (untracked, pruned after 14 days).

## What govkit does on your machine

**The session hook** is the only part that runs without being asked. It runs at session start and at stop, in the repo Claude Code is working in. Source: [`hooks/docs-freshness.mjs`](hooks/docs-freshness.mjs).

- **Does nothing** in a repo without `govkit.json`, or with `"sessionHook": false` under `guardrails["docs-sync-check"]`.
- **Reads:** `govkit.json`, the declared dates in the tracker docs, and git's refs, log, diff and status. It makes no `gh` calls.
- **Network:** git, to the repo's own `origin`, and nothing else. It runs `git ls-remote --heads origin <working branch>` when a session first starts and at each stop (8 s limit). At stop it also runs `git fetch origin <working branch>`, only when origin's tip moved during the session, for example because a PR merged on GitHub (20 s limit). No other hosts, no telemetry, no analytics.
- **Writes, all inside `.git/`:** its session state in `.git/govkit/session-*.json` (untracked, pruned after 14 days). When the stop-time fetch runs, git updates the remote-tracking ref `origin/<working branch>`, stores the fetched objects and writes `FETCH_HEAD`, exactly as a `git fetch` you ran yourself would. It never touches your working tree, the index or your local branches.
- **Never reads `.govkit/session.md`.** A repo's own steps run only inside `/govkit-session`, and only after you have trusted that file. The trust record is `.git/govkit/session-trust.json` (its hash; never committed). See [docs/EXTENDING.md](docs/EXTENDING.md).
- **Says:** at session start, a note into the session if a tracker is stale. At stop, once per change, it asks for the session-close checklist when the working branch gained code and no tracker changed.

**The skills** run only when you invoke them, and act through Claude Code's normal tool permissions. `/govkit-init` writes the files listed under [What it scaffolds](#what-it-scaffolds) into your repo; `--upgrade` replaces owned files only on your yes. The one file it edits that it does not own is `package.json`, and only when a release renames a script runner (0.8.0): just the scripts that run the old file, shown as a diff first. Neither commits. `/govkit-session` and the release gate use `gh` against your GitHub repo. The scripts init installs run only when you or your CI run them.

**To remove govkit:** `claude plugin uninstall govkit`. The hook and skills go with it. Files `/govkit-init` created stay in your repo, because they are yours: keep using them without the plugin, or delete them, along with `.git/govkit/`.

## `/govkit-doctor` — is this project actually conformant?

Every other guardrail checks the code. This one checks the guardrails.

```bash
node scripts/govkit-doctor.mjs          # report
node scripts/govkit-doctor.mjs --ci     # exit 1 if a declared guardrail is missing
node scripts/govkit-doctor.mjs config   # show the current configuration
```

Every guardrail is **OK**, **SKIPPED** (declared off, with a reason — a decision), or **MISSING** (declared on, absent — a finding). Never silently absent.

It exists because of a real failure: a project adopted govkit, govkit did not yet ship the hooks or the doc-sync runner, and the project ran for weeks **less protected than repos that had ignored the standard** and kept their own copies. Nothing errored, because adopting a standard feels like a completion. `/govkit-doctor` is the command that would have said so on day one.

## The Local Release Gate

When GitHub Actions can't run (minutes used up, an outage), the release gate runs your CI checks locally and posts the evidence to the PR: the substitute for CI, never a way around it. See [docs/modules/release-gate.md](docs/modules/release-gate.md).

## Language scope

**Node/TypeScript-first**, but not Node-only:
- The guardrail structure (`CLAUDE.md`, `PROJECT-HUB`, branch flow, `/govkit-session`) is language-agnostic.
- The release gate's `checks` are **arbitrary shell commands** — put `cargo test`, `pytest`, `go build`, etc. in `release-gate.config.json`. The only Node tie is that the gate script runs via `tsx`, so a non-Node project just needs Node available to run it.
- First-class non-Node scaffolding (e.g. a `make`/`just` target instead of npm scripts) is a future enhancement.

## FAQ and help

Short answers, each linking to its guide: [docs/FAQ.md](docs/FAQ.md). Inside Claude Code, **`/govkit-help`** answers from the docs of the version you have installed.

## Versioning

govkit follows [semver](https://semver.org/). While it is below 1.0, a **breaking change** (a renamed skill, a moved file, a changed `govkit.json` key) is a **minor** bump, never a patch, and always comes with upgrade steps. Every release is a `v<version>` tag on `main`, and [CHANGELOG.md](CHANGELOG.md) lists what changed, including which files in your repo `/govkit-init --upgrade` will update.

## Roadmap

Release history: [CHANGELOG.md](CHANGELOG.md). Open work: [GitHub issues](https://github.com/techsilon-oss/govkit/issues).

Planned: doc frontmatter convention and stamping; a lessons log; first-class non-Node scaffolding (`make`/`just` instead of npm scripts).

### Note on 0.2.0

0.1.0 deferred the hooks and doc-sync to a "full tier" that did not exist. The effect was that projects adopting govkit as their **only** source of guardrails ended up less protected than projects that ignored it — the opposite of the intent.

That is why guardrails are now **on by default**, why skipping one requires a recorded reason, and why `/govkit-doctor` exists. **Upgrading from 0.1.0:** re-run `/govkit-init` in an existing project — it is non-destructive and installs only what is absent — then `node scripts/govkit-doctor.mjs` to confirm.

## Releasing govkit itself

1. Bump `version` in `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`, and add the `CHANGELOG.md` entry. If an owned template changed, the entry names the file (the doc-sync gate enforces this).
2. `node tools/build-template-history.mjs`, which adds this release's template hashes, so `--upgrade` can recognise files it wrote.
3. `node skills/govkit-init/upgrade.mjs record`, which records the version in govkit's own `govkit.json` (govkit runs its own guardrails).
4. `npm test` and `npm run release:check -- --pr`. Both enforce steps 1–3.
5. Commit all of it as the PR's last commit. After the merge, tag `v<version>` on the merge commit and publish a GitHub Release with the changelog entry.

## License

Apache License 2.0 from 0.13.1. See [LICENSE](LICENSE) and [NOTICE](NOTICE). Earlier releases stay under the license they were published with: MIT from 0.6.1 to 0.13.0, CC0-1.0 up to and including 0.6.0.

Contributions are signed off under the [DCO](https://developercertificate.org/) (`git commit -s`); a required check enforces it.

---

Published by Techsilon LLC. Maintained by [@jisujit](https://github.com/jisujit). Contact: oss@techsilon.com. Security reports: [SECURITY.md](https://github.com/techsilon-oss/.github/blob/main/SECURITY.md). "govkit" and "Techsilon" are trademarks of Techsilon LLC: see [TRADEMARKS](https://github.com/techsilon-oss/.github/blob/main/TRADEMARKS.md). govkit follows the [techsilon-oss kit standard](https://github.com/techsilon-oss/.github/blob/main/KIT-STANDARD.md).
