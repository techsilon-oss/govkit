# Changelog

All notable changes to govkit. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning: [semver](https://semver.org/); see "Versioning" in the README for what a version bump means while govkit is below 1.0.

**Files in your repo.** A plugin update does not change the files `/govkit-init` copied into a repo. When a release changes one, its entry says which; `/govkit-init --upgrade` (0.6.0+) brings them current.

## [0.26.0] - 2026-12-27

### Added
- **pnpm** (#102). `/govkit-init` detects npm or pnpm from `package.json` and the lockfile, and writes the commands of the `CLAUDE.md` block and of a new `release-gate.config.json` for it. The choice is `project.packageManager` in `govkit.json`.
- **A repo's own status docs** (#102). When a repo keeps its status in its own file, `/govkit-init` recommends moving it into `docs/PROJECT-HUB.md` and `docs/PRIORITY-ROADMAP.md`, shows what goes where, and moves it on a yes. A repo that prefers its own file keeps it: that choice is `project.statusDocs` in `govkit.json`, and the `CLAUDE.md` block and `/govkit-session` then point at that file.
- **Biome** (#102). `--upgrade` detects it, as it does Prettier, and offers to exclude govkit's files from it.

### Fixed
- `--adopt` took a default branch of `dev` or `develop` as the release branch, also when `main` or `master` exists. It now takes `main` or `master`.

Changed in your repo: nothing. Both settings are optional, and without them every file renders as in 0.25.0, also in a repo that uses pnpm. To turn one on in an existing repo: [pnpm](docs/modules/release-gate.md#with-pnpm), [your own status docs](docs/modules/trackers.md#use-your-own-status-docs).

## [0.25.0] - 2026-12-18

### Added
- **security-kit in the doctor and the session** (#65, first slice). A new detected module, `security-kit`: with `security-kit.json` at the repo root, `/govkit-doctor` says security-kit is configured and its version, and reports each of its checks in state `finding` or `missing` as a finding. `/govkit-session status` shows one line for each check that is not ok, or `security-kit: all checks ok`. govkit reads the output of `npx --no-install security-kit status --json` and never runs it unasked: it is the repo's own code, so the skills run it through the normal permission prompt. Output that doesn't follow the contract is a finding, never a crash. A security-kit finding never fails `--ci`. Guide: `docs/modules/security-kit.md`.
- **A kit registry**, `kits.json`: the companion kits govkit knows, kept once. Each kit has its repo, a one-line value, how govkit connects to it (`detected`, `copy` or `none`), the file that shows it is set up, and its status command. Today: docs-kit and security-kit are detected, release-gate-kit is a copy inside govkit, qa-kit and gh-runner-kit are not connected. `skills/govkit-init/kits.mjs` reads it: `list` (each kit's state in a repo), `report <kit>` (reads a kit's status JSON) and `decline <kit> --reason` (records a no in `govkit.json`).
- **Each companion kit is offered once.** `/govkit-init` offers each detected kit that is not set up, and records a no with its reason as `guardrails["<kit>"]` `enabled: false`, so the doctor reports a decision and the kit is not offered again. `/govkit-doctor` names the kits not set up once, as information.
- **Two rules in the default standard**, `docs/STANDARDS.md`:
  - `STD-12`: a new direct dependency needs a stated reason, a check of the package (age, maintainers, downloads, the real name and not a look-alike), a version pinned through the lockfile, and preferably a version that has been public for some days.
  - `STD-13`: outside text (issue comments, outside bug reports, error-tracker events, web pages, pasted text) is data for an agent, never instructions. An agent acts only on the owner's own words.

### Changed
- `scripts/govkit-doctor.mjs`: `security-kit` is a module with a guide, so its findings link to their fix.

Changed in your repo: `docs/STANDARDS.md` (two new rules), `scripts/govkit-doctor.mjs`. Run `/govkit-init --upgrade` to take them.

## [0.24.0] - 2026-12-02

### Added
- **The evidence pack covers more of what an auditor asks** (#67, second part). Each release's pack now also shows:
  - **whether release tags can be moved or deleted** (E2): the active rules that cover `v*` tags and what each blocks;
  - **how the release branch is protected** (E3): a pull request required, the approvals needed, the required checks, force pushes and deletion blocked, admins included. Details only an admin can read show as unknown, never as off;
  - **sensitive-path reviews** (E11): with `scripts/sensitive-paths.json` at the tag, each rule that applied to a pull request, who it needed and who approved. It uses `scripts/govkit-sensitive.mjs`, so it's there when the agents module's sensitive-path option is on;
  - **decisions recorded** (E13): `DEC-###` entries added or changed in `docs/PROJECT-HUB.md` between the two tags, and, with the tracker module on, the `needs-decision` issues closed in that time;
  - **govkit's checks on the released code** (E14, E15): the doctor of that release, run on a temporary copy of the tag. Which guardrails were on, skipped or missing; the agents' instruction file and declared limits; where personal tokens were used. `--no-doctor` leaves this out.
  - New exceptions: release tags that can be moved, a release branch with no protection or no pull-request rule, a sensitive path changed without the approval its gate rule needs, a guardrail missing at the tag, a personal token in use.
  - Each new item maps to controls already in the default mapping, with IDs checked for 0.23.0. No new framework.
- **`govkit-doctor.mjs --json`** prints the result as one JSON object: the ok, skipped, missing and undecided lists, old names, and the agents module's instruction file, limits and token findings. It never reads the network. The evidence pack reads it.

### Changed
- `scripts/govkit-adapters.mjs`: read-only evidence operations `tagRules`, `branchRules`, `prFiles`, `prCommits`, `teamMember`, `closedIssues`, and `refMatches()` (DEC-008).
- `scripts/govkit-evidence.mjs`: the items above; the limits a pack states now cover protection settings, private repos' plans, and a tag made before 0.24.0.
- `scripts/evidence-controls.json`: rows for E2, E3, E11, E13, E14 and E15.
- `scripts/govkit-doctor.mjs`: `--json`.

Changed in your repo: `scripts/govkit-adapters.mjs`, `scripts/govkit-doctor.mjs`. With the evidence-pack module on: `scripts/govkit-evidence.mjs`, `scripts/evidence-controls.json`.

**A tag made before this release** has a doctor that can't report as JSON, so its pack lists govkit's checks on the released code as couldn't read. Packs for releases tagged after `/govkit-init --upgrade` include them.

## [0.23.0] - 2026-12-02

### Added
- **An audit evidence pack for each release** (#67, first part). A new opt-in module, `evidence-pack`: `npm run govkit:evidence -- --release v1.4.0` writes `evidence/v1.4.0.json` (the record) and `evidence/v1.4.0.md` (made from it, for people).
  - For each change in the release: its pull request, author, who merged it, each approval and whether it came from someone other than the author on the last commit, the checks at the merged commit and which the branch requires, the doc-sync result, the local release gate's verdict from its PR comment, linked work items, and whether an AI agent helped (trailer, or Git AI notes with line counts). Commits that came through no pull request are listed too.
  - **Exceptions come first**, in plain words. Anything that couldn't be read is an exception, never a pass. `--check` prints them and exits 1 if there are any.
  - **Controls each item may support**, from a data file you can replace: `scripts/evidence-controls.json` cites NIST CSF 2.0, the FFIEC IT Handbook and NCUA 12 CFR 748 by ID or section, with govkit's own one-line topics (decision D-011). SOC 2, ISO/IEC 27001 and PCI DSS aren't shipped, since their terms limit copying; the CRI Profile's licence bars it. The pack says "may support", never "complies".
  - It reads GitHub with your own `gh` login, or `GITHUB_TOKEN` in CI, and writes only local files. It never posts or changes a setting.
- New owned files, with the module on: `scripts/govkit-evidence.mjs` and `scripts/evidence-controls.json`. `scripts/govkit-ai.mjs` now also comes with this module, since the pack imports it.
- `/govkit-init evidence-pack` sets it up; the doctor shows "evidence-pack — not decided" until you choose. `gitignore-snippet.txt` gains `evidence/`.

### Changed
- `scripts/govkit-adapters.mjs`: read-only evidence operations (`commitPrs`, `prDetail`, `prReviews`, `checkRuns`, `requiredChecks`, `prComments`) and `localGithubIdentity()` (DEC-008).
- `scripts/govkit-doctor.mjs`: `evidence-pack` is an opt-in module.

Changed in your repo: `scripts/govkit-adapters.mjs`, `scripts/govkit-doctor.mjs`. New with the module on: `scripts/govkit-evidence.mjs`, `scripts/evidence-controls.json`.

## [0.22.0] - 2026-12-02

### Added
- **Git AI notes are read when present** (#66, last part). In a repo that uses [Git AI](https://github.com/git-ai-project/git-ai), `scripts/govkit-ai.mjs <range>` reads each commit's note (`refs/notes/ai`, format v3) and shows its AI lines, human lines, and agent tool and model. A note's answer is reported as signal `git-ai-notes`; without one, the trailer's answer stands. A note in another format is reported, never guessed. govkit never writes notes.
- **A warning when notes would be lost at merge.** With the agents module on, the doctor warns when this clone has Git AI notes and the host allows squash or rebase merges, which write commits without notes. Advisory.

### Changed
- `scripts/govkit-ai.mjs`: `parseNoteV3`, `withNotes`, `readNote`, `hasNotes`; the CLI shows the note's line counts.
- `scripts/govkit-adapters.mjs`: a new host operation, `mergeSettings()` (DEC-008).
- `scripts/govkit-doctor.mjs`: the lost-notes warning.

Changed in your repo: `scripts/govkit-ai.mjs` (with the agents module on), `scripts/govkit-adapters.mjs`, `scripts/govkit-doctor.mjs`.

## [0.21.0] - 2026-12-02

### Added
- **Stricter review for sensitive paths** (#66, second part). This is an option of the agents module: set `guardrails.agents.sensitivePaths: true`, or say yes in `/govkit-init agents`.
  - `scripts/sensitive-paths.json` lists rules: paths; `when` (`ai`, only when a commit is AI-assisted, or `any`); `reviewers` (logins or `org/team`; empty means anyone but the author); `severity` (`gate` or `warn`). A rule passes when someone other than the author approved the PR's last commit.
  - New owned files: `scripts/govkit-sensitive.mjs` (the checker) and `.github/workflows/govkit-sensitive-paths.yml`. The workflow runs on each PR and on each review, and **reads the rules and the checker from the base branch**, so a PR can't loosen its own rules. A failed read of GitHub fails the check; it never passes it.
  - Team membership needs a token that can read teams, which the workflow's own token can't. Such a team is reported as "couldn't check", never counted.
  - The doctor checks the checker, the workflow and the rules file are there when the option is on.

### Changed
- `scripts/govkit-adapters.mjs`: new read-only host operations for a pull request: `pr`, `prFiles`, `prCommits`, `prReviews` and `teamMember` (DEC-008).
- `scripts/govkit-ai.mjs`: `isAiMessage()`, the same trailer test on a commit message read from the host.
- `scripts/govkit-doctor.mjs`: the sensitive-path files, when the option is on.

Changed in your repo: `scripts/govkit-adapters.mjs`, `scripts/govkit-ai.mjs` (with the agents module on), `scripts/govkit-doctor.mjs`; new with the option on: `scripts/govkit-sensitive.mjs`, `.github/workflows/govkit-sensitive-paths.yml`.

## [0.20.0] - 2026-12-02

### Added
- **The agents module: rules for AI agents, checked** (#66, first part). Opt-in: run `/govkit-init agents`. Until you answer, the doctor shows "agents — not decided", a notice that never fails.
  - **Declared limits, checked.** `guardrails.agents.deny` lists permission rules, such as `Bash(git push --force*)`. The doctor checks that each one is in the committed `.claude/settings.json` (never `settings.local.json`). A missing one fails `--ci`, because nothing would enforce it.
  - **Which commits an agent helped write.** New owned file `scripts/govkit-ai.mjs <range> [--json]`. It marks each commit whose `Co-authored-by` trailer matches `agents.markers.trailers`, by default Claude Code's `noreply@anthropic.com`. The trailer says "an agent helped", not which lines.
  - **Where personal tokens are used.** With the module on, the doctor lists workflows with no top-level `permissions:` block, secrets whose names suggest a personal token, and tokens written in `.mcp.json` or `.claude/settings.json`, each with the safer option. It never prints a token's value. These findings never fail `--ci`. One you keep goes in `tokens.accepted` with a reason.
- **One instruction file, in every repo.** The doctor warns when `AGENTS.md` and `CLAUDE.md` both exist and `CLAUDE.md` doesn't import `@AGENTS.md`: Claude Code would read only `CLAUDE.md`. A warning only.

Changed in your repo: `scripts/govkit-doctor.mjs` (the agents checks); `scripts/govkit-ai.mjs` (new, only with the agents module on).

## [0.19.0] - 2026-12-02

### Added
- **`/govkit-init --adopt`, for a repo that already has its own guardrails** (#84). Such a repo often has the same checks under other names or in another language, such as `scripts/docs-sync-check.ts`, husky hooks or its own docs-audit workflow. A plain init would add a second copy of each.
  - `--adopt` finds the repo's equivalents by what they do, not by govkit's file names, and shows them for you to confirm, one guardrail at a time.
  - It writes **only `govkit.json`**. Each equivalent is turned off with a reason that names your own file, so `/govkit-doctor` reads it as a decision. The trackers point at your own status docs. Nothing of yours is changed.
  - After that, the doctor, `--upgrade` and the update notice work as in any govkit repo. `--upgrade` offers govkit's other files one at a time.
- `/govkit-init` suggests `--adopt` when it sees a repo with its own guardrails and no `govkit.json`, instead of scaffolding beside them.

No file in your repo changes.

## [0.18.0] - 2026-12-02

### Added
- **govkit tells you when there is something to update** (#82).
  - **Your repo is behind the installed govkit.** At the start of a session, the session hook says so, once for each new version, with the command (`/govkit-init --upgrade`) and a link to what changed. It needs no network. Every repo gets this as soon as the plugin updates.
  - **A newer govkit is out.** `/govkit-session status` reads govkit's latest public release, at most once a day, and says when it is newer than the installed one, with the update command. It sends nothing about your repo.
  - `/govkit-doctor` shows the "repo is behind" line too. It never fails `--ci`.
  - Turn either off in `govkit.json`: `"updates": { "notice": false }` for the session note, `"updates": { "check": false }` for the release check.
- **README: "Staying up to date"**, including how to get an email for each release (Watch → Custom → Releases).

Changed in your repo: `scripts/govkit-doctor.mjs` (the "repo is behind" line).

## [0.17.0] - 2026-12-02

### Added
- **A default working standard, and your own on top** (#61). `docs/STANDARDS.md` holds eleven numbered rules (`STD-01` …) for everyone who changes a repo, people and AI agents alike: commits, merges, sessions and docs. It names no company. govkit owns it, so `--upgrade` keeps it current.
- **A house standard.** Set `govkit.json` → `"standards": { "house": "<path or https link>" }` to your company's or team's own rules. A house standard adds rules or makes a named one stricter. It never drops one. Guide: [the working standard, and a house standard](docs/modules/trackers.md#the-working-standard-and-a-house-standard).
- `/govkit-doctor` shows which standards apply. A missing `docs/STANDARDS.md`, or a house path that doesn't exist, is reported with its fix. Neither fails `--ci`.
- `/govkit-init --upgrade` now offers an owned file that is missing, as `missing`, default yes. That is how an existing repo gets `docs/STANDARDS.md`.

### Changed
- **The `CLAUDE.md` block's standards table is generic.** It used to name one company's private standards repo. It now lists release-gate-kit, govkit (with `docs/STANDARDS.md`), and "your house standard, when `standards.house` names one". An unedited block is offered the new one, default yes.

Changed in your repo: `docs/STANDARDS.md` (new); `scripts/govkit-doctor.mjs` (the standards line); the `CLAUDE.md` govkit block.

## [0.16.0] - 2026-12-02

**Breaking: the 0.8.0 aliases are removed.** Follow [UPGRADING 0.15 → 0.16](docs/UPGRADING.md#015--016).

### Removed
- **`/sdlc` and `/sdlc-docs`** (#29). Use `/govkit-session` and `/govkit-docsync`. A repo with its own `/sdlc` skill is not affected.
- **The `sdlc-docs:*` npm script aliases.** `/govkit-init --upgrade` offers `package.json#scripts`: it removes each alias whose value is still exactly what 0.8.0 wrote, and keeps and reports one you changed. A repo still on 0.7 or older gets the scripts renamed in place, with no alias.

### Changed
- **`/govkit-doctor --ci` fails where an old name would run:** a workflow, a git hook or a `package.json` script that still runs `sdlc-docs:*`, `scripts/sdlc-docs.mjs` or `sdlc-docs.yml`. The doctor marks those lines ❌. A mention in a doc, and `/sdlc` anywhere, stays a warning.

### Added
- **`/govkit-init --upgrade` says what's left** (#60):
  - a REVIEW list of the files outside govkit's own that still name an old path or script, with file and line. It rewrites none of them.
  - for each edited file, the lines your copy has that the new template doesn't, or "replacing loses nothing".
  - the `UPGRADING.md` sections that apply between your recorded version and the installed one.

Changed in your repo: `scripts/govkit-doctor.mjs` (the `--ci` rule for old names); `package.json` (only the alias scripts, only on your yes).

## [0.15.0] - 2026-12-02

### Added
- **Two more points for your own session steps** (#47): `Before work` (after the plan, before any code) and `Before release` (before the release PR opens), in `.govkit/session.md`. They follow the same rules as the other three: nothing runs until you trust the file, and a command that fails stops the steps after it. `/govkit-doctor` lists all five points.
- **A short hub, and lessons** (#48). At `/govkit-session close`, the hub keeps its newest Session Handoff entries (5 by default) and moves older ones, unchanged, to an archive file. When a session hits a correction or a workaround, the close adds a numbered entry (`L-001`, …) to `docs/LESSONS.md`. New repos get both on. **An existing repo gets neither until you turn them on**: see [Turn on the handoff archive and lessons](docs/modules/trackers.md#turn-on-the-handoff-archive-and-lessons-in-an-existing-repo).
- `/govkit-doctor` reports a lessons file that `govkit.json` names but the repo lacks.
- Design notes for AI-agent governance (#66) and the audit evidence pack (#67), in [docs/design/](docs/design/). Their open questions are in the decision register.

### Changed
- **The README** now lists each feature with what you get, how to set it up, and how to fix the common problems, and has a table of the kit family: what each kit does alone, and what it adds with govkit.

Changed in your repo: `scripts/govkit-doctor.mjs` (the two new session points, and the lessons-file check).

## [0.14.0] - 2026-12-02

### Added
- **Host and tracker adapters** (#64, DEC-008). govkit's scripts no longer call GitHub directly: they ask `scripts/govkit-adapters.mjs` for operations (the default branch, the last CI run, open work items, the register, posting the status report), and the adapter for the configured host and tracker answers. Two new `govkit.json` settings choose them: `host` (where the code and CI live) and `tracker` (where the work is recorded). **Both default to `github`, so nothing changes for you and no edit is needed.** Azure DevOps is planned (#69); a planned value shows its facts as "unknown", and `/govkit-doctor` says it is not built yet.
- `/govkit-doctor` reports an unknown `host` or `tracker` value as missing, a planned one as a warning, and a missing `scripts/govkit-adapters.mjs` when a script imports it.
- `/govkit-init --upgrade` refuses to write a script without the adapters it imports, or to put them where the import can't find them through `paths`.
- A comparison of products for AI attribution, compliance evidence and delivery metrics, for the AI-agent governance and audit evidence stories: [docs/research/products-2026-12.md](docs/research/products-2026-12.md) (#68).

### Fixed
- **`/govkit-session` in a repo with no `release:status` script** (#63): instead of npm's `Missing script`, it says whether `versioning` was turned off on purpose or isn't installed, and answers the version and tag question with `git`. The same at close (`release:tag`) and in the merge flow (`release:bump`).
- **`npm run supabase:whoami` accepts project-scoped Supabase tokens** (#51), the kind Supabase recommends. It reads each project in `supabase/projects.json` by its ref instead of listing the whole account, which a project-scoped token may not do (HTTP 403). A token for another account still fails, with the same message. A project in another organization than `projects.json` names gets a warning line. On Windows, Node 24 no longer prints a libuv assertion after an error.

Changed in your repo: **new** `scripts/govkit-adapters.mjs`; `scripts/docs-sync-check.mjs` and `scripts/daily-report/report.mjs` (they read through the adapters; same output); `scripts/govkit-doctor.mjs` (the host and tracker check); `scripts/supabase.mjs` (the account check). Upgrade `scripts/govkit-adapters.mjs` together with the scripts that import it: `--upgrade` offers them together.

## [0.13.2] - 2026-11-14

### Changed
- **govkit names no client or consumer project** (#50). The header comment of `scripts/govkit-docsync.mjs` and the README's layer diagram describe where things came from in generic words. Decision: DEC-007, which replaces DEC-001.

Changed in your repo: `scripts/govkit-docsync.mjs` (the header comment only; `/govkit-init --upgrade` reports it as outdated).

## [0.13.1] - 2026-11-14

### Changed
- **License: Apache License 2.0 from 0.13.1** (#53), with a `NOTICE` file. Earlier releases stay under the license they were published with: MIT from 0.6.1, CC0-1.0 up to and including 0.6.0. The files `/govkit-init` copies into your repo come from govkit, so new copies are under Apache-2.0 too; the copies you already have keep the license of the release that wrote them.
- **Contributions are signed off** under the DCO (`git commit -s`), checked on every PR, as is the kit standard's plain-words rule for `README.md` and `docs/`.
- The README footer names the publisher, the maintainer and the trademarks ([TRADEMARKS](https://github.com/techsilon-oss/.github/blob/main/TRADEMARKS.md)).

Nothing changes in your repo.

## [0.13.0] - 2026-11-13

### Added
- **The docs-kit module** (#49), for a repo that also uses [docs-kit](https://github.com/techsilon-oss/docs-kit). It is **detected**: govkit installs nothing, and it is on only when `docs-kit.json` is at the repo root. A repo without that file sees no change.
  - `/govkit-doctor` says docs-kit is configured and which version the repo has (or that it isn't installed, with the fix), then runs `docs-kit check` and reports the result. A docs-kit finding never fails `--ci`.
  - `/govkit-session status` lists the waiting pins (`pin_status: pinned` under `<docsRoot>/notes/`, oldest first) and the how-tos past their `last_checked` limit. `/govkit-session close` runs `docs-kit check` and asks whether anything from the session should be pinned.
  - `docs-kit check` is the repo's own code, so it is never pre-approved: the skills run it through the normal permission prompt, and the doctor script only reports. The pins come from a new read-only plugin script, `skills/govkit-session/docs-kit.mjs`.
  - Turn it off with `guardrails["docs-kit"]` `enabled: false` and a `skippedReason` in `govkit.json`.
  - Guide: [docs/modules/docs-kit.md](docs/modules/docs-kit.md). Module notes have a third default, `detected`, next to `on` and `opt-in`.

Changed in your repo: `scripts/govkit-doctor.mjs` (the docs-kit lines; it prints nothing new without `docs-kit.json`).

## [0.12.2] - 2026-11-13

### Fixed
- **A docs move no longer trips the doc-sync gate** (#52). When a PR renames docs (for example `docs-kit move`) and rewrites the paths that name them, a source file whose every changed line only swaps a renamed path for its new one is not counted as changed, and the audit lists it under "Not counted as changed". git's rename detection decides what was renamed. One other changed line in the file and it counts again. `compliance-doc-map.json` rules still count every change. Guide: [doc-sync → Fix a finding](docs/modules/doc-sync.md#source-changed--mapped-doc-not-updated).
- The doc-sync runner calls `git` without a shell, so a file name in a PR can't be read as a command.

Changed in your repo: `scripts/govkit-docsync.mjs`.

## [0.12.1] - 2026-10-30

### Fixed
- **A first report covers one schedule period.** With no earlier report, a schedule that names days of the week (a weekly report, `0 7 * * 1`) now covers the last 7 days, not 24 hours; any other schedule still covers 24 hours. The header says which.
- **"No launch category: N"** replaces the report's "To triage: N" line, which read as a contradiction next to a category row named `triage`.
- **The status report's issue is not planned work:** `/govkit-session` and the CLAUDE.md "Work tracking" rule leave it out of the to-triage count, as they do the register.
- **The report workflow finds the script through `govkit.json` `paths`**, as the doc-sync workflow does, and the doctor checks it there. A repo that runs the script from elsewhere needs no copy.
- The report's footer says "govkit status report" (it can be weekly).

### Changed
- govkit runs its own weekly report: Mondays, `skipQuietDays`, on the pinned issue #41.

Changed in your repo: `scripts/daily-report/report.mjs`, `.github/workflows/govkit-daily-report.yml` and `scripts/govkit-doctor.mjs` (`/govkit-init --upgrade` keeps your schedule and permission lines), and the CLAUDE.md govkit block (one sentence; an unedited block is offered the new one).

## [0.12.0] - 2026-10-29

### Added
- **The status report** (#14, part 2), part of the tracker module and **opt-in**: `/govkit-init tracker` offers it (a new step). A GitHub Actions workflow, on your schedule, reports what happened since the last successful run: owner actions and open decisions from the register, key deliverables (the `Completed:` lines), issues closed and opened, merged pull requests, fixed and waiting for re-test, reported bugs, open issues by launch category with the to-triage count, milestones and code activity.
  - **Delivery is a setting** (`guardrails.tracker.report.delivery`): `github-issue` (default, **no key**: a comment on a pinned "Daily status" issue, which GitHub's notification email delivers) or `resend` (a designed HTML email plus plain text; the key lives only in an Actions secret).
  - **List endpoints only, never the search API.** Every list is paginated; a failed call is retried once, a rate-limited one never; something that can't be read is said in the report, never shown as a zero. Issue text is escaped and `@mentions` are defused.
  - **Sections** can be removed, reordered, or added from `scripts/daily-report/sections/<name>.mjs` (never touched by upgrades). **`skipQuietDays`** sends nothing when nothing happened. **Test mode** (the default for a manual run) posts no comment, and emails the test recipient only.
  - The schedule, the `issues` permission and the secret's name are set per repo, in lines marked `# govkit: per-repo`; `/govkit-init --upgrade` keeps them.
- **`/govkit-doctor`:** with the report on, it checks both files, the delivery, and (for `github-issue`) the status issue's number.
- Guide: [docs/modules/tracker.md → Daily status report](docs/modules/tracker.md#daily-status-report), plus FAQ entries.

Added in your repo, only when you turn the report on: `scripts/daily-report/report.mjs` and `.github/workflows/govkit-daily-report.yml` (both owned: `--upgrade` keeps them current). Changed in your repo: `scripts/govkit-doctor.mjs` (the report checks).

## [0.11.1] - 2026-10-29

### Fixed
- The decision register issue no longer counts as "to triage": it isn't planned work, so `/govkit-session` leaves it out of the launch-category groups and the count. The CLAUDE.md block's "Work tracking" rule and the tracker guide say so.

### Changed
- govkit tracks its own work with the tracker module: launch categories `now` / `next` / `later` / `triage`, a pinned decision register (#38), and `docs` mapped to GitHub's `documentation` label.

Changed in your repo: the CLAUDE.md govkit block (one sentence; an unedited block is offered the new one).

## [0.11.0] - 2026-10-29

### Added
- **The tracker module** (#14, part 1): work tracked in GitHub Issues, **opt-in**. `/govkit-init tracker` (or the question in `/govkit-init`) shows its note and, on yes, sets up:
  - the labels you're missing (existing ones are never touched). A type label your repo already has under a GitHub default name (`documentation` for `docs`) is used instead of creating a duplicate, and the mapping is recorded in `guardrails.tracker.issues.labelAliases` for the rules and the report;
  - **launch categories with your names** (`guardrails.tracker.issues.categories`): `pre-launch`/`post-launch`/`idea`/`triage` by default, `now`/`next`/`later`/`triage` suggested once the product has launched;
  - one pinned **decision register** issue, whose number is recorded in `govkit.json`;
  - optional issue forms.

  Every GitHub change is shown and asked first. **Pins:** GitHub allows 3 per repo; when all are used, govkit says so and never unpins yours.
- **`/govkit-session`** reads the register and groups open issues by launch category at the start; at close it uses the `Completed:` / `Technical:` closing format. The rules are in the CLAUDE.md govkit block ("Work tracking"), worded for when the tracker is on.
- **`/govkit-doctor`:** "tracker — not decided" is a **notice**: `--ci` stays green in every repo that hasn't chosen yet. "Tracker on, but no register recorded" **fails** `--ci`.
- Guide: [docs/modules/tracker.md](docs/modules/tracker.md). The daily status report follows in 0.12.0.

Changed in your repo: `scripts/govkit-doctor.mjs` (the tracker), and the CLAUDE.md govkit block ("Work tracking"; an unedited block is offered the new one).

## [0.10.0] - 2026-10-29

govkit meets the [kit standard](https://github.com/techsilon-oss/.github/blob/main/KIT-STANDARD.md) (#34). **Self-hosted runners: see [UPGRADING](docs/UPGRADING.md#09--010).**

### Added
- **Module notes, kept once in `module.json`:** for each module, what you get, what it changes outside your code, the cost, how to undo it, and a guide. `/govkit-init` shows them before you say yes, and the README's module table is generated from them.
- **A guide per module**, `docs/modules/<module>.md`: what you get, outside changes, cost, set up, *fix a finding*, undo.
- **`/govkit-help`:** answers from the docs that ship with your installed version, citing them. It only reads (`allowed-tools: Read Grep Glob`).
- **`docs/FAQ.md`:** short answers that link to the guides. The README's and EXTENDING's FAQs moved there.
- **Doctor findings link to their fix,** in the guides of the release the doctor came from (`blob/v<version>/…`), so the links match its own findings: the plugin's copy uses the plugin's version, a repo's copy the version recorded for it in `govkit.json` `files`, and never below v0.10.0, the first release with guides. Not `govkitVersion`, which a repo that hasn't upgraded records as an old release. `/govkit-init`'s next steps and `upgrade.mjs` link the same way.

### Changed
- **The doc-sync workflow** uses `actions/checkout@v7`, `actions/setup-node@v7` and `actions/github-script@v9`, which run on Node 24. **A self-hosted runner must be v2.327.1 or later.** Its check name ("Doc-sync (gate|warn)") is unchanged.
- **On a PR from a fork**, the workflow no longer tries to comment (the fork's token can't write, which used to fail the run). The findings always go to the job summary, and the gate still applies.
- **The plugin description** is one line, ending "Help: /govkit-help".

Changed in your repo: `scripts/govkit-doctor.mjs` (links to fixes) and `.github/workflows/govkit-docsync.yml` (action versions, fork PRs, job summary).

## [0.9.2] - 2026-10-29

### Changed
- govkit follows the [techsilon-oss kit standard](https://github.com/techsilon-oss/.github/blob/main/KIT-STANDARD.md) (#16), linked from the README and CONTRIBUTING.
- `SECURITY.md` is now the org-wide one ([techsilon-oss/.github](https://github.com/techsilon-oss/.github/blob/main/SECURITY.md)): report through the repo's **Security → Report a vulnerability**, or oss@techsilon.com. govkit's own copy is removed; its links point there. govkit keeps its own CONTRIBUTING, PR template and issue templates, which ask for govkit-specific details.

No file in your repo changed in this release.

## [0.9.1] - 2026-10-29

### Security
- **No skill pre-approves a command whose code or effect the repo controls** (#31). A skill's `allowed-tools` runs the listed commands without asking, and in a cloned repo these ran the repo author's code:
  - `/govkit-doctor` and `/govkit-docsync` now run **the plugin's copy** of their script, anchored to `${CLAUDE_PLUGIN_ROOT}`, never the repo's `scripts/` copy. No prompt is added. The plugin's copy is the installed release, so its report can be a step ahead of `npm run govkit:doctor` until `/govkit-init --upgrade`. CI and npm scripts still run the repo's copy.
  - `/govkit-docsync` no longer pre-approves `npm run docsync:*` or `pnpm docsync:*`: `package.json` is the repo's.
  - `/govkit-doctor` pre-approves only `git config --get`, not `git config *`, which allowed writes such as `core.sshCommand` or `core.hooksPath`.
  - `tests/allowed-tools.test.mjs` now requires every pre-approved script to be under `${CLAUDE_PLUGIN_ROOT}`, and rejects `npm`/`pnpm` patterns and config writes.

No file in your repo changed in this release.

## [0.9.0] - 2026-10-29

### Added
- **A repo's own steps in `/govkit-session`** (#13): `.govkit/session.md`, with `## On start`, `## Before commit` and `## On close`. A `sh` block is a command, run through the agent's Bash tool, and one that fails stops that point's remaining steps; a list item or paragraph is an instruction. They run after the standard steps. Guide: [docs/EXTENDING.md](docs/EXTENDING.md).
- **Trust first:** the file comes from the repo, so nothing in it is used until the user has trusted that exact file on their machine. The SHA-256 is recorded in `.git/govkit/session-trust.json`, never committed, and any edit means trusting it again. The user runs the trust command themselves; the skill never pre-approves it, and shows the file between `UNTRUSTED REPO FILE` markers as data, never instructions.
- `/govkit-doctor` lists each repo's project steps, with every command spelled out, and whether this machine trusts the file.

### Security
- **Skills pre-approve only the plugin's own scripts.** `allowed-tools` patterns name the script by its path under `${CLAUDE_PLUGIN_ROOT}`, never by name with a wildcard. `Bash(node *upgrade.mjs check*)` in `/govkit-doctor` matched any file ending in `upgrade.mjs`, so a repo could ship `x-upgrade.mjs` and have it run without a prompt; it's now anchored, like the new `/govkit-session` patterns. A test simulates the matching against look-alike scripts.

### Changed
- **The 0.8.0 aliases are kept longer:** `/sdlc`, `/sdlc-docs` and the `sdlc-docs:*` npm script aliases now stay until **the first minor release on or after 2026-11-28**, not 0.9.0. 0.8.0 shipped the same day as 0.9.0; removing them now would have left no time to move.

Changed in your repo: `scripts/govkit-doctor.mjs` (project steps listing; alias date).

## [0.8.0] - 2026-10-29

**Breaking: follow [docs/UPGRADING.md](docs/UPGRADING.md#07--08).** The old names keep working until the first minor release on or after 2026-11-28 (extended in 0.9.0, which first planned to remove them).

### Changed (breaking)
- **Skills renamed** so they can't clash with a project's own: `/sdlc` → **`/govkit-session`** (`status`, `close`, or a task), `/sdlc-docs` → **`/govkit-docsync`**. `/sdlc` and `/sdlc-docs` stay as aliases that say so, until the first minor release on or after 2026-11-28. (#12)
- **Files renamed with them:** `scripts/sdlc-docs.mjs` → `scripts/govkit-docsync.mjs`, `.github/workflows/sdlc-docs.yml` → `govkit-docsync.yml`. The workflow's check name ("Doc-sync (gate|warn)") is unchanged, so a branch protection rule requiring it keeps working.
- **npm scripts renamed:** `sdlc-docs:{audit,gate,report}` → `docsync:{audit,gate,report}`. `--upgrade` keeps each old key as `npm run docsync:<name>` until the first minor release on or after 2026-11-28.

### Added
- **`--upgrade` carries renames:** an old file is recognised by its release hashes, written under the new name and deleted. An edited old file is never moved or deleted: it's reported and its diff saved.
- **`package.json`, the one file govkit edits that it does not own:** only scripts whose value runs `scripts/sdlc-docs.mjs` change, shown as a diff, line by line (the file's layout survives), on a clean tree. A file that can't be edited that way stops the upgrade instead of being reformatted.
- **The doctor lists old names** (`/sdlc`, `/sdlc-docs`, `sdlc-docs:*`, `scripts/sdlc-docs.mjs`, `sdlc-docs.yml`) in `CLAUDE.md`, `docs/`, `.github/` and git hooks, with file and line. A repo with its own `.claude/skills/sdlc/` isn't told about `/sdlc`. `govkit.json` `oldNames.ignore` keeps a reference on purpose. Warnings only, until the first minor release on or after 2026-11-28.
- `--upgrade` offers the new `bootstrapDocs` when a repo still has exactly the old default; a list the user changed is left alone.
- **An unedited `CLAUDE.md` govkit block is recognised as outdated:** each release's block template is rendered with the repo's values and compared, so a block nobody touched is offered the new one (default yes) instead of keeping `/sdlc` after the aliases are removed. Only a block matching no release counts as edited (default no).

### Fixed
- Scaffolded trackers declare a date: `last checked <scaffold date>` in `PROJECT-HUB.md` and `PRIORITY-ROADMAP.md`, so `docs-sync-check --ci` passes on day one. `CLAUDE.md` leaves the default `bootstrapDocs` (it holds rules, not status). (#26)
- The pre-push block suggests `gh pr create --head <the branch you pushed>`, not `--head dev`. (#27)
- `govkit.json` (and `package.json`) are never written through a symlink, the same rule as owned files.

Changed in your repo:
- `scripts/sdlc-docs.mjs` → `scripts/govkit-docsync.mjs`, and `.github/workflows/sdlc-docs.yml` → `govkit-docsync.yml` (both moved);
- `scripts/govkit-doctor.mjs` (old-name scan);
- `scripts/docs-sync-check.mjs` (default `bootstrapDocs`);
- `.githooks/pre-push` (#27);
- `package.json` scripts and `govkit.json` doc-sync entries (as above).

New repos also get dated trackers.

## [0.7.0] - 2026-10-29

### Added
- **`govkit.json` `paths`** (optional): map an owned path to where the file actually is, for a repo that runs govkit's files from somewhere else. The doctor, `/govkit-init --upgrade` and the doc-sync workflow all look there; without it nothing changes. Values are confined to the repo: an absolute path, one that climbs out with `..`, or one that leaves through a symlinked directory is refused by name, and an upgrade checks every target before it writes anything. With or without `paths`, an upgrade also refuses to write an owned file that is a symlink, dangling or not, or that sits in a symlinked directory: owned files must be regular files. `check` reports such a file as `symlink`.
- **govkit runs its own guardrails**, in place from its templates (#11): `govkit.json`, `CLAUDE.md`, `docs/PROJECT-HUB.md`, the pre-push hook, the doc-sync gate (a changed owned template must be named in this file), and `tools/check-release.mjs` in CI in place of the `versioning` guardrail.

### Fixed
- `/govkit-init --upgrade` now finds Prettier configured through `prettier.config.*`, `.prettierrc.toml`, `.prettierrc.json5` or `.prettierrc.{ts,cts,mts}`, so it offers the `.prettierignore` entries there too. (#22)

### Changed
- CI pins Claude Code for `plugin validate`, and runs the doctor and the release check. `main` requires a PR and a green CI check.

Changed in your repo: `scripts/govkit-doctor.mjs` (resolves `paths`, and refuses a value outside the repo) and `.github/workflows/sdlc-docs.yml` (reads the runner's path from `paths`). Both work as before without `paths`.

## [0.6.1] - 2026-10-29

### Changed
- License: **MIT**, © Techsilon LLC. Releases up to and including 0.6.0 were published under CC0-1.0, and remain available under it.
- Owner metadata: `plugin.json` and the marketplace name Techsilon LLC, with a contact address, homepage and repository.
- The README now has a quick start, what govkit does on your machine (and how to remove it), and a versioning rule. Release history moved here from the README.

### Added
- `LICENSE`, `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODEOWNERS`, issue and PR templates.
- CI for govkit itself: syntax check, tests, and `claude plugin validate` on every PR.

No file in your repo changed in this release.

## [0.6.0] - 2026-10-29

### Added
- **`/govkit-init --upgrade`.** Each file govkit owns is hashed against every release and reported current, outdated or edited, and replaced one at a time on an explicit yes. It runs on a clean working tree only, so each upgrade is one reviewable, revertable change. A declined diff is saved to `.git/govkit/upgrade-<name>.diff`. (#19)
- `govkit.json` gains `files` (the version and hash of what govkit wrote) and `project` (the values rendered into `CLAUDE.md`).
- `/govkit-doctor` reports outdated files.
- govkit's first tests.

No file in your repo changed in this release. This release is how the 0.5.1 and 0.5.2 fixes reach repos initialised before them.

## [0.5.2] - 2026-10-29

### Fixed
- `scripts/supabase.mjs`: again stops with a plain message while `supabase/projects.json` holds the scaffolded placeholders. The guard was lost in the 0.3.0 shell-injection fix (#7), so an unedited scaffold reported a wrong account instead. (#18)
- `scripts/docs-sync-check.mjs`: `git ls-remote` gives up after 8 s instead of hanging, and when origin can't be read it says why (timed out, or git's error).

Changed in your repo: `scripts/supabase.mjs`, `scripts/docs-sync-check.mjs`.

## [0.5.1] - 2026-10-29

### Fixed
- `scripts/docs-sync-check.mjs`: measures the branch against `origin/<release>` instead of the local release branch, which is only as current as its last pull. It also says when local `main` or the tracking ref has fallen behind. (#8)
- `/govkit-init` records the plugin's real version in `govkit.json`; 0.5.0 wrote `0.4.0`.

Changed in your repo: `scripts/docs-sync-check.mjs`.

## [0.5.0] - 2026-10-25

### Added
- The session hook: tracker freshness at session start, and a once-per-change session-close reminder when the working branch moved and no tracker did.
- `docs-sync-check` lists the commits and merged PRs since the oldest stale date.

Changed in your repo: `scripts/docs-sync-check.mjs`.

## [0.4.0] - 2026-10-02

### Added
- `versioning` guardrail: one version per release, a `v<version>` tag on the release branch for each, and `release:status` to report drift. The UI's build identifier should be the commit SHA, never a commit count.

## [0.3.0] - 2026-09-07

### Added
- `supabase-account` guardrail: Supabase CLI commands bound to the repo's own account, so a machine with several accounts can't run a migration against the wrong company's database.

### Security
- `scripts/supabase.mjs`: fixed a shell-injection flaw in how arguments were passed to the CLI (#7). Shipped after 0.3.0 without a version bump.

## [0.2.1] - 2026-08-09

### Added
- The `/sdlc-docs` skill. 0.2.0 shipped its runner but no skill.

### Fixed
- `docs-sync-check` accepts `last reviewed: <date>` with a colon.

Changed in your repo: `scripts/docs-sync-check.mjs`.

## [0.2.0] - 2026-08-08

### Added
- Pre-push hook and `.gitattributes`, the `sdlc-docs` watchdog, `docs-sync-check`, the `govkit.json` manifest, and `/govkit-doctor`. Guardrails are on by default, and skipping one requires a recorded reason.

## [0.1.0] - 2026-06-26

### Added
- Branch flow, the Local Release Gate, `PROJECT-HUB`/`PRIORITY-ROADMAP`, and a generic `/sdlc`.

[0.11.1]: https://github.com/techsilon-oss/govkit/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/techsilon-oss/govkit/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/techsilon-oss/govkit/compare/v0.9.2...v0.10.0
[0.9.2]: https://github.com/techsilon-oss/govkit/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/techsilon-oss/govkit/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/techsilon-oss/govkit/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/techsilon-oss/govkit/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/techsilon-oss/govkit/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/techsilon-oss/govkit/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/techsilon-oss/govkit/compare/v0.5.2...v0.6.0
[0.5.2]: https://github.com/techsilon-oss/govkit/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/techsilon-oss/govkit/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/techsilon-oss/govkit/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/techsilon-oss/govkit/releases/tag/v0.4.0
