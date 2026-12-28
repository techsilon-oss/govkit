# govkit — Project Hub

last checked 2026-12-27

> Decisions, current state, and session-to-session context. `/govkit-session status` reads this file. Repo facts (branches, tags, CI, issue counts) are not copied here: `npm run docs:sync-check` and `npm run release:check -- --pr` print them from git and GitHub.

## Current Status

- **Stage:** live. Public on GitHub, installed from the marketplace (`claude plugin install govkit --marketplace techsilon-oss/govkit`).
- **Released:** the latest `v*` tag; `CHANGELOG.md` has the history.
- **Health:** `npm test`, and CI on every PR (`.github/workflows/ci.yml`). `main` is protected: a PR and green **Validate and test**, **DCO sign-off** and **Plain words** are required. `v*` tags can't be moved or deleted (ruleset).
- **Last session:** 2026-12-27, 0.26.0 on `feat/package-manager`, in review: #102 (pnpm commands, a repo's own status docs, Biome detection, the release branch `--adopt` picks).
- **Standing setup:** govkit runs its own weekly status report on the pinned issue #41 (Mondays ~07:00 UTC, `skipQuietDays`) and tracks its work with the tracker (register #38; categories now/next/later/triage). The e2e repo `jisujit/govkit-e2e` is kept, its schedule disabled (enable, run, disable for each manual test).
- **Now:** nothing labelled `now` since #51 closed; the next pick is the owner's.
- **Next, in order:** #78 (period evidence packs: one pack per quarter, built from the release packs, plus unreleased commits), then release-gate-kit#5 (gate result as JSON, for #67).
- **Also next, order not set yet:** #93 (one account guard for every service CLI; D-012 decided), #94 (docs to the kit standard: STE100 how-tos, the docs-kit layout), #65 (kit family; first slice in 0.25.0: registry, security-kit, offer once; next: `status --json` for docs-kit and qa-kit, `--add`/remove), #80 (idea: a company-wide policy every repo gets, builds on #61), #90 (idea: agent insights).
- **Later:** #69 (Azure DevOps; needs the owner action in #38), #70 (delivery metrics), #71 (security kit). #15 and #25 are ideas.

## Key Decisions Log

### DEC-001: Provenance comments stay as they are
**2026-10-27 · Decided in qa-kit (DEC-014) · Replaced by DEC-007 (2026-11-14).** Provenance comments in govkit's templates and README stay as written, including names of the repos the files came from. Consumers that want different wording keep a local edit; `/govkit-init --upgrade` reports such a file as `edited` and defaults to keeping it.

### DEC-002: Trunk flow — feature branch → PR → main
**2026-10-29 · Active.** govkit has no `dev` branch. Every merge to `main` is a release, so each PR that ships is its own release PR (version bump as its last commit) and is tagged after the merge. `main` is protected with admins included; force pushes and deletion are blocked.

### DEC-003: govkit runs its guardrails in place
**2026-10-29 · Active.** Rather than a second copy of each script under `scripts/`, `package.json` runs them from `skills/govkit-init/templates/`, and `govkit.json` `paths` tells the doctor, `upgrade.mjs` and the doc-sync workflow where they are. The one real copy is `.github/workflows/govkit-docsync.yml`, because workflows must live there. CI and a test hold govkit to "doctor and upgrade check report clean".

### DEC-004: Versioning checked by `tools/check-release.mjs`, not `release-version.mjs`
**2026-10-29 · Active.** `release-version.mjs` reads `package.json` and bumps on a working branch; govkit's version lives in the plugin manifests, and it has no working branch. The `versioning` guardrail is skipped with that reason, and `check-release.mjs` checks govkit's rules in CI: the manifests agree; CHANGELOG, template history and govkit.json know the version; and (on PRs) main's release is tagged. Generalising `release-version.mjs` is an idea issue, for when a second plugin repo needs it.

### DEC-005: Every govkit skill name starts with `govkit-`
**2026-10-29 · Active (0.8.0, #12).** Projects have their own `/sdlc` skills, and two skills with one name give wrong advice that looks right. So `/sdlc` → `/govkit-session`, `/sdlc-docs` → `/govkit-docsync`; typing `/govkit` lists the whole kit. A rename ships with one version of aliases, moves the files that carried the old name (except the workflow's check name, which a branch protection rule may require), and `--upgrade` carries it: unedited files move, edited ones stay with their diff saved, and `package.json` changes only where a script runs the renamed file.

### DEC-006: A repo's own session steps are used only after the user trusts that exact file
**2026-10-29 · Active (0.9.0, #13).** `.govkit/session.md` is repo-authored, so a cloned repo could use it to run commands or give the agent instructions. Claude Code's permissions don't fully cover that (allowlists, auto mode). So nothing in it is used until the user has trusted it by hash (`.git/govkit/session-trust.json`, never committed). Any edit means re-trusting. The agent never trusts it: the user runs the trust command, the skill doesn't pre-approve it, and the file is shown between UNTRUSTED markers as data. Command steps run through the agent's Bash tool, never from a govkit script.

### DEC-007: govkit names no client or consumer project
**2026-11-14 · Active (D-001 in #38, #50). Replaces DEC-001.** govkit is a product anyone can install, so its files, templates and issues describe problems generically and name no client or consumer project. Provenance notes stay, in generic words ("generalised from an earlier in-house version"). Review enforces it; there is no automated check, because the list of names would itself name them, and a list kept in repository settings is one more thing to maintain. A consumer that edited its copy of a template keeps it; `/govkit-init --upgrade` reports it as `edited`.

### DEC-008: GitHub is the default; the code host and the tracker sit behind adapters
**2026-12-02 · Active (D-002 in #38). Replaces the 2026-10-29 note in #15.** GitHub (repos, Issues, Actions) stays the default and comes first. Where the code lives (`host`) and where the work is recorded (`tracker`) are two separate settings in `govkit.json`, because teams mix them (for example GitHub repos with Azure Boards while moving). Every script and skill calls one set of operations; only the adapter differs, so there is one module and one path, never a second product (#64). A missing setting means `github`, so existing repos need no edit. Azure DevOps comes through adapters (#69). Jira is a business-facing add-on on top of any tracker, never the work record (#15). Companion kits all follow the docs-kit way: detected, offered, reported, never built by govkit (#65).

### DEC-009: Service accounts are configuration in govkit core, not a kit per service
**2026-12-10 · Active (D-012 in #38, #93).** One account guard in core replaces `supabase-account`. govkit owns the rule (a repo's service accounts must match what it expects) and the provider format; each service is a data file, and a team adds a file for a service govkit does not know, without a govkit release. A repo that declares no accounts sees no change. A new kit is made only for a part with users or releases of its own outside govkit (as docs-kit and release-gate-kit have), never one kit per kind of service (databases, payments, hosting).

### DEC-010: A new project setting never changes a repo that lacks it
**2026-12-27 · Active (0.26.0, #102).** `project.packageManager` and `project.statusDocs` change what govkit renders. A repo that has govkit and lacks them renders exactly as before, even when its disk shows pnpm or its own status file: detection runs only at init and adopt. An upgrade that offered new text because of what it found would ask every such repo to review a change nobody there made. A test compares the rendering with the last release before the settings.

### DEC-011: The hub and the roadmap are the standard; a repo's own status docs are the exception
**2026-12-27 · Active (0.26.0, #102).** When `/govkit-init` finds a repo's own status docs, it recommends moving their content into the hub and the roadmap. One layout in every repo keeps later releases a plain upgrade. A repo that wants its own docs keeps them through `project.statusDocs`. Nothing is moved or deleted without a yes.

## Session Handoff

### Session 1 — 2026-10-29 — 0.5.0 tagged through 0.6.1 shipped, dogfooding started
- Tagged the untagged 0.5.0. Shipped 0.5.1 (#8, ground truth vs `origin/main`), 0.5.2 (#18, Supabase guard; `ls-remote` timeout and reason), 0.6.0 (#19, `/govkit-init --upgrade`, the first tests) and 0.6.1 (#11 PR 1: MIT, owner, CHANGELOG, CI, GitHub Releases, topics, branch protection).
- Found in passing: init's `govkitVersion` literal (fixed 0.5.1); the CI-only Linux file-mode bug in a test fixture (fixed 0.6.1).
- Shipped 0.7.0 (#24): govkit runs its own guardrails; `paths` confined to the repo, owned files must be regular files. `main` protected.
- 0.8.0 (#12 + #26 + #27) in review: rename with aliases, `--upgrade` renames, the package.json exception, old-name scan, `bootstrapDocs` offer.
- Shipped 0.8.0 (#28): the rename, with `--upgrade` carrying it; an unedited CLAUDE.md block counts as outdated.
- 0.9.0 (#13) in review: project steps behind a trust step. The aliases were kept longer, because 0.8.0 had shipped the same day (#29 moved to on or after 2026-11-28).
- Shipped 0.9.0 (#30), with the review fix: pre-approvals anchored to `${CLAUDE_PLUGIN_ROOT}`, tested in a live `dontAsk` session. v0.8.0's release notes now give the new alias date.
- 0.9.1 (#31) in review: the remaining pre-approvals of repo code removed.
- Shipped 0.9.1 (#32): no pre-approved command runs repo code or writes config.
- #16: created `techsilon-oss/.github` (KIT-STANDARD.md, org SECURITY/CONTRIBUTING/issue templates) in PR .github#1; govkit 0.9.2 links it. Four kit checklist issues drafted for review.
- #16 done: techsilon-oss/.github created (KIT-STANDARD.md, org SECURITY/CONTRIBUTING/issue templates, profile), its `main` protected; private vulnerability reporting enabled on all five repos; govkit 0.9.2 shipped (#33); checklists posted (govkit#34, qa-kit#2, release-gate-kit#3, gh-runner-kit#1).
- 0.10.0 (#34) in review.
- Shipped 0.10.0 (#36): module notes, guides, /govkit-help, version-pinned fix links (the doctor links to its own release, never below v0.10.0).
- Shipped 0.11.0 (#37): the tracker module, end-to-end tested on a private throwaway repo (since deleted); docs ↔ documentation alias found there and fixed.
- 0.11.1: govkit's own tracker on: 11 labels created, register #38 pinned, open issues categorised (#14 now, #29 next, #25 and #15 later and typed idea); the register left out of the to-triage count.
- 0.12.0 on `feat/daily-report`: the status report (github-issue or resend delivery, per-repo workflow lines kept by `--upgrade`, `skipQuietDays`, custom sections), with its tests. End-to-end in `jisujit/govkit-e2e` (kept; reused for future e2e): github-issue test and real runs, skipQuietDays both ways, Resend test sends from a verified domain. It found two bugs, fixed: test runs moved the window; a status issue unknown to a resend setup counted as to triage (setup fix: pass `--issue`). The guide shows both deliveries; the screenshots contain no addresses.
- Shipped 0.12.0 (#40), tagged with a Release. 0.12.1 on `feat/weekly-report`: govkit's weekly report on #41 (2 of 3 pins), a first report covers one schedule period (7 days for a weekly schedule), "No launch category" wording, the status issue left out of to-triage, the report script found through `paths`.
- Shipped 0.12.1 (#42), tagged with a Release. The weekly report's test-mode run on `main` covered the last 7 days and posted nothing. #14 closed (the PR's wording closed it at the merge; the `Completed:` comment was added after). Lesson: a PR body names a later issue close without "close", "fix" or "resolve" before the number.

### Session 2 — 2026-11-13 to 2026-11-14 — 0.12.2, 0.13.0 and 0.13.1
- Shipped 0.12.2 (#54, for #52): a source file whose only changes swap a renamed doc path for the new one no longer trips the doc-sync gate. The runner now calls `git` without a shell.
- Shipped 0.13.0 (#55, for #49): the docs-kit module, default `detected` (on when `docs-kit.json` exists, govkit installs nothing). `docs-kit check` is repo code, so the skills run it through the permission prompt; the doctor script only reports.
- 0.13.1 (#56, for #53): Apache-2.0 from 0.13.1 (earlier releases keep MIT or CC0), `NOTICE`, DCO and plain-words jobs in CI. Every commit is now signed off (`git commit -s`). Shipped 0.13.1, tagged with a Release; DCO sign-off and Plain words made required on `main`; tag ruleset "Protect release tags" on `refs/tags/v*` (no update, no deletion).
- Lesson: the release check fails on the next PR until the last merge is tagged. Tag right after each merge, then rebase the next PR.
- Local `npm test` on Windows fails some tests with `EPERM`/`ENOTEMPTY` while removing temp folders, on a clean `main` too. Linux CI is the check.
- Triaged #47, #48, #50, #51. D-001 decided (b): DEC-007 replaces DEC-001. Shipped 0.13.2 (#59, for #50), tagged with a Release: no client or consumer project names in files or issue text; no automated name check (a list of names would itself name them). Opened #61: govkit ships a default standard, and a house standard adds to it.

### Session 3 — 2026-12-01 to 2026-12-02 — planning: adapters, kits, governance stories
- Status read: docs current, 0.13.2 tagged, #60 and #63 had no category (now `next`).
- D-002 decided, recorded as DEC-008: GitHub stays the default; host and tracker behind adapters; Jira an add-on (#15 rewritten); all kits follow the docs-kit way.
- Opened #64 (adapters, no behaviour change, with a 0.13.2 upgrade test), #65 (kit family: add later, remove, upgrade), #66 (AI-agent governance, including personal access tokens), #67 (audit evidence pack), #68 (product research; Git AI first), #69 (Azure DevOps), #70 (delivery metrics), #71 (security kit).
- Owner action in #38: create the Azure DevOps test organisation, needed for #69 only.
- #29's date has passed: the next minor release removes the aliases, after checking that no consumer still uses them.
- Shipped 0.14.0 (#73): #64 adapters (`scripts/govkit-adapters.mjs`, `host`/`tracker` settings, owned files can require each other in `--upgrade`, an upgrade test from 0.13.2), #63, #51 (not yet run with a real project-scoped token), #68 (`docs/research/products-2026-12.md`; findings posted on #66 and #67). Merged #72 (DEC-008).
- Lesson: the auto-mode classifier blocks force-pushes, even to a feature branch, and pushing a release tag. Add follow-up commits instead of rewriting; the maintainer runs or approves the tag push.
- Shipped 0.15.0 (#76, tagged and released): #47, #48 (handoff archive, `docs/LESSONS.md`), design notes for #66 and #67 (open questions are D-003 to D-010 in #38), the README rewritten as a plain feature list with the kit family. Opened README PRs in the four kits.
- Read-only check before #29: no consumer repo runs the `sdlc-docs:*` aliases from CI; pre-0.8 repos still run the real old runner, which `--upgrade` renames.
- 0.16.0 on `feat/remove-aliases`: #29 (aliases removed; `package.json#scripts` upgrade item; doctor `--ci` fails where an old name runs) and #60 (REVIEW list, lines an edited file would lose, UPGRADING sections to read). main was merged in with `-s ours`, since its tree equalled the branch's squashed 0.15.0 commit.
- Shipped 0.16.0 (#77, tagged and released); merged docs-kit#15, qa-kit#3 (merge commits only there), release-gate-kit#4, gh-runner-kit#2.
- Owner decided D-003 to D-010 (#38). Opened #78, #79, #80 and release-gate-kit#5; the PAT stance draft is on #66.
- 0.17.0 on `feat/default-standard`: #61. `docs/STANDARDS.md` (owned, STD-01 to STD-11), `standards.house`, a generic CLAUDE.md standards table, an advisory doctor line; `--upgrade` now offers missing owned files.
- Shipped 0.17.0 (#81, tagged and released).
- Owner asked how other teams learn about a new version: nothing told them. Opened #82; 0.18.0 on `feat/update-notice`: a once-per-version notice from the session hook (no network), a once-a-day release check in `/govkit-session status`, the doctor line, and README "Staying up to date".
- Shipped 0.18.0 (#83, tagged and released). The owner's machine had auto-update on for govkit's marketplace: Claude Code installed 0.18.0 at the next start; a running session keeps its version until restarted.
- A repo with its own guardrails and no `govkit.json` had no path in (`--upgrade` refused, a plain init would duplicate checks). Opened #84; 0.19.0 on `feat/adopt`: `adopt.mjs plan|write`, finds equivalents by purpose, writes only `govkit.json`.
- 0.20.0 on `feat/agents` (#66 part A): `guardrails.agents` (opt-in), deny rules checked against the committed `.claude/settings.json`, `scripts/govkit-ai.mjs` (AI commits from the trailer), advisory token listing, the `@AGENTS.md` import check. govkit runs the module on itself.
- 0.21.0 on `feat/sensitive-paths` (#66 part 3): `scripts/govkit-sensitive.mjs` + `govkit-sensitive-paths.yml` (rules from the base branch; a failed read fails), PR operations in the adapters. govkit runs it on itself, warn-only (one maintainer can't approve their own PR).
- 0.22.0 on `feat/ai-notes` (#66 last part): `parseNoteV3`/`withNotes` in govkit-ai.mjs (reads refs/notes/ai v3, never writes), `mergeSettings()` host op, the doctor's lost-notes warning.
- Merged and tagged 0.19.0 to 0.22.0 (#85 to #88) in order, restacking each next PR on main with `-s ours`. Owner decided D-011.
- 0.23.0 on `feat/evidence-pack` (#67 part 1): `scripts/govkit-evidence.mjs` and `scripts/evidence-controls.json` (NIST CSF 2.0, FFIEC, NCUA 748 only), `githubEvidenceSource` in the adapters, `evidence-pack` opt-in module. govkit runs it on itself. Found: this clone has real Git AI notes (git-ai is installed; also on origin), so the lost-notes warning in govkit's own doctor is correct.
- Merged and tagged 0.23.0 (#89). Git AI notes had been pushed to origin with a personal address in them: the remote `refs/notes/ai` was deleted, Git AI's author address set to a noreply one, and the local notes backed up and removed. Opened #90 (agent insights, an idea for later).
- 0.24.0 on `feat/evidence-pack-2` (#67 part 2): tag and branch protection (E2, E3), sensitive-path results (E11, rules at the tag), decisions from the hub and closed `needs-decision` issues (E13), the release's own doctor run with the new `--json` on a temporary worktree of the tag (E14, E15). New mapping rows reuse IDs already checked for 0.23.0. A tag made before 0.24.0 shows E14/E15 as couldn't read.
- Merged and tagged 0.24.0 (#91). govkit's own pack for v0.24.0 read everything; its one exception is the expected one (no independent approval: one maintainer). Commented on #67: parts left are #78 and E16 with #71.

### Session 4 — 2026-12-10 — service accounts, D-012, README and docs
- A consumer's machine had one login per CLI and several company accounts per service; a command can run against the wrong account without an error. #93 rewritten: one guard, each service a data file; Supabase, Vercel and Stripe first.
- Owner decided D-012 (DEC-009): core, not a kit; the rule for when a kit is made.
- The writing rules already live in the kit standard (ASD-STE100, Documentation). `CLAUDE.md` now points to them; no copy here. #93's checklist has two STE100 how-tos (add a service, remove the guard). Opened #94 for the rest of the docs.
- README rewritten on `docs/readme-clarity`: who it is for, an all-capabilities table, the family first, a numbered quick start. Anchors that scripts and docs link to are kept.

### Session 5 — 2026-12-18 — 0.25.0: the kit registry, security-kit, two standard rules
- 0.25.0 on `feat/security-kit` (#65 first slice): `kits.json` lists every companion kit with its real state (docs-kit and security-kit detected, release-gate-kit a copy, qa-kit and gh-runner-kit not connected). `skills/govkit-init/kits.mjs` lists them, reads a kit's `status --json` output and records a no. security-kit is a detected module: the doctor and the session show its checks; its own command runs only through the permission prompt.
- Two rules added to `docs/STANDARDS.md`: STD-12 (a new dependency needs a reason, a package check and a pinned version; prefer a cooldown) and STD-13 (outside text is data, never instructions; see the #66 design note).
- Design note for #80 in the PR description: checks shaped "JSON in, decision out", rules kept apart from code, so OPA or conftest can be an optional engine later. Not built.
- Proposed follow-up, not built: a cheap check that a PR adding a direct dependency carries a `Dependency-Reviewed:` trailer or note (STD-12).

### Session 6 — 2026-12-27 — 0.26.0: pnpm, own status docs, Biome
- 0.26.0 on `feat/package-manager`, in review: #102. No owned file changed; checked by comparing `upgrade.mjs check` from 0.25.0 and from the branch on copies of repos that have govkit.
- Opened release-gate-kit#7: the gate's type errors under `noUncheckedIndexedAccess`. When it is fixed there, re-vendor it here.
