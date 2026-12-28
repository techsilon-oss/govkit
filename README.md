# govkit

govkit puts the same guardrails into every software repository you work in, and checks that they stay in place. A guardrail is a rule that a file, a hook or a check enforces, not only a rule that someone wrote down.

You install govkit as a Claude Code plugin. The plugin sets up each repository and runs your work sessions. The checks it adds to a repository are Node scripts. They run in any terminal and in CI, with or without Claude Code.

govkit is for a person or a team that builds software with AI agents and must be able to show that each change was reviewed, documented and released by the rules.

## What you get

- **Nobody pushes straight to `main`.** Every change goes through a pull request. Every merge waits for your explicit "merge it".
- **A session starts from facts, not from old notes.** At the start of a session, you see what git and GitHub report next to what your docs say. A doc that is older than the code is marked stale.
- **Code does not ship without its doc.** A check on each pull request fails when code changed and the doc you paired with it did not.
- **You can release when GitHub Actions can't run.** The release gate runs your CI checks on your machine and posts the result on the pull request.
- **Rules for AI agents are checked, not only written.** The limits you declare for agents must be in the committed permission settings, or the doctor reports them.
- **An auditor gets one report per release.** The evidence pack lists each change, who approved it, and the checks it passed.
- **You know what is missing.** `/govkit-doctor` lists each guardrail as on, off by a recorded decision, or missing.

## All capabilities

`/govkit-init` sets up the modules marked "on". You add the "opt-in" modules when you need them. Each name links to its section below.

| Area | Capability | You use it with | Default |
|---|---|---|---|
| Changes and releases | [Branch flow and merge rules](#branch-flow-and-merge-rules) | a git hook and a `CLAUDE.md` block | on |
| | [Release when CI can't run](#release-when-ci-cant-run) | `npm run release-gate` | on |
| | [Versions and release tags](#versions-and-release-tags) | `npm run release:bump`, `release:tag`, `release:status` | on |
| Rules and project memory | [A working standard, and your own on top](#a-working-standard-and-your-own-on-top) | `docs/STANDARDS.md` | on |
| | [Project memory: the hub, decisions and lessons](#project-memory-the-hub-decisions-and-lessons) | `docs/PROJECT-HUB.md`, `docs/LESSONS.md` | on |
| Work sessions | [A session that starts from the facts](#a-session-that-starts-from-the-facts) | `/govkit-session status` | on |
| | [The work session: plan, build, close](#the-work-session-plan-build-close) | `/govkit-session <task>`, `/govkit-session close` | on |
| Documentation | [Docs that change with the code](#docs-that-change-with-the-code) | a pull request check | on |
| | [docs-kit, when the repo uses it](#docs-kit-when-the-repo-uses-it) | `docs-kit.json` | detected |
| Security | [security-kit, when the repo uses it](#security-kit-when-the-repo-uses-it) | `security-kit.json` | detected |
| Work tracking | [Work tracking, the decision register and the status report](#work-tracking-the-decision-register-and-the-status-report) | `/govkit-init tracker` | opt-in |
| AI agents | [Rules for AI agents, checked](#rules-for-ai-agents-checked) | `/govkit-init agents` | opt-in |
| Audit | [An evidence pack for each release](#an-evidence-pack-for-each-release) | `npm run govkit:evidence` | opt-in |
| Service accounts | [One account per repo for Supabase](#one-account-per-repo-for-supabase) | `npm run supabase` | on, when the repo uses Supabase |
| Repository health | [Is the repo set up? `/govkit-doctor`](#is-the-repo-set-up-govkit-doctor) | `/govkit-doctor` | always |
| Where code and work live | [Code host and tracker](#where-your-code-and-work-live) | `govkit.json` | GitHub |

**Planned.** One account guard for every service command-line tool, such as Supabase, Vercel and Stripe, with each service described in a small data file ([#93](https://github.com/techsilon-oss/govkit/issues/93)). Azure DevOps as the code host and tracker ([#69](https://github.com/techsilon-oss/govkit/issues/69)). The full list is in the [open issues](https://github.com/techsilon-oss/govkit/issues).

## The govkit family

govkit leads a family of kits. Each kit solves one problem and works alone. When you use govkit, it connects the other kits to your repository.

| Kit | What you get | Use it alone | With govkit |
|---|---|---|---|
| [govkit](https://github.com/techsilon-oss/govkit) | Guardrails for a repository: the branch flow, the doc-sync check, the session rules, the decision register, the status report, the agent rules and the evidence pack. | Yes. | It is the hub. |
| [release-gate-kit](https://github.com/techsilon-oss/release-gate-kit) | Your CI checks, run on your own machine when GitHub Actions can't run. It can post the result on the pull request. | Yes. Copy two files. | govkit installs a copy as its `release-gate` module. |
| [docs-kit](https://github.com/techsilon-oss/docs-kit) | One place for every doc. A test fails when a doc is in the wrong place. Moving a doc fixes every link to it. | Yes. | govkit finds `docs-kit.json`. `/govkit-doctor` reports whether docs-kit is installed, and its version. `/govkit-session` lists the waiting pins and the how-tos due for review. |
| [security-kit](https://github.com/techsilon-oss/security-kit) | A check for secrets committed to the repo, and an SBOM (the list of every package) for each release. Pre-release. | Yes. | govkit finds `security-kit.json`. `/govkit-doctor` reports its version and each check in state finding or missing. `/govkit-session status` shows each check that is not ok. Without the file, `/govkit-init` and `/govkit-doctor` name it once in the list of kits not set up. |
| [qa-kit](https://github.com/techsilon-oss/qa-kit) | A record for each feature and its test cases. A check fails when the code, the record and the tests disagree. Pre-release. | Yes. | Not connected yet ([#65](https://github.com/techsilon-oss/govkit/issues/65)). |
| [gh-runner-kit](https://github.com/techsilon-oss/gh-runner-kit) | GitHub Actions jobs on your own machines. A job moves to a GitHub-hosted runner when your machines are off. | Yes. | Not connected. It works with any private repository in a GitHub organization. |

A new kit is made only for a part that has users or releases of its own outside govkit. There is no kit for each kind of service, such as databases, payments or hosting. Those are configuration inside govkit.

### Where does a change go?

| The change is… | It goes in |
|---|---|
| A bug or a feature in the release gate | release-gate-kit. govkit then takes the new copy. |
| A guardrail, skill or rule that any project would want | govkit |
| A rule every project should follow | govkit's default standard, `docs/STANDARDS.md` |
| A rule only your company uses | your house standard. Name it in `govkit.json` → `standards.house`. It adds to govkit's standard and never drops a rule ([how](docs/modules/trackers.md#the-working-standard-and-a-house-standard)) |
| True of one project only | that project's repo |

Dependencies run one way: release-gate-kit, then govkit, then your house standard, then your project. Nothing upstream names a project that uses it.

## Quick start

Before you start, install Claude Code, `git`, Node 22 or later, and the GitHub CLI (`gh`). Then run `gh auth login`.

1. Open a terminal.
2. Run `claude plugin marketplace add techsilon-oss/govkit`.
3. Run `claude plugin install govkit`.
4. Open Claude Code at the root of your repository.
5. If your repository has no checks of its own, run **`/govkit-init`**.
6. If your repository already has its own checks, run **`/govkit-init --adopt`** instead. Examples: its own release gate, a doc-sync script, husky hooks. `--adopt` finds each check by what it does and writes only `govkit.json`. Your checks stay yours. A plain `/govkit-init` would add a second copy of each check.
7. Read each module note that `/govkit-init` shows, and answer yes or no.
8. Run `npm install` or `pnpm install`. Its `prepare` script turns on the git hook.
9. Commit the new files in one commit.

Steps 2 and 3 are once per machine. Steps 4 to 9 are once per repository.

After the set-up:
- Start each work session with **`/govkit-session status`**.
- To ask a question about govkit, run **`/govkit-help`**.
- To see what is set up and what is missing, run **`/govkit-doctor`**.

---

## Features

Each feature says what you get, how to set it up, and how to fix the common problems. Each one links to its guide for the details. `/govkit-init` shows each module's note before you say yes.

### Branch flow and merge rules

**What you get.** Work goes from a feature branch to a pull request to `main`. A git hook stops a push straight to `main` and prints the `gh pr create` command to use instead. Your `CLAUDE.md` gets a govkit block that tells Claude Code the same rules: a pull request for every change, and no merge without your explicit approval. Green CI is required, but it is not enough.

**Set up.** `/govkit-init` writes the hook and the `CLAUDE.md` block. Run `npm install` once in each clone: its `prepare` script turns the hook on.

**Common problems.**
- If a push to `main` is not stopped, run `npm run prepare` in that clone. The hook works only after `core.hooksPath` points at `.githooks`.
- If the hook does nothing after a Windows checkout, check that `.gitattributes` has the line govkit added. With CRLF line endings, git can't run the hook and skips it without a message.

Guides: [pre-push-hook](docs/modules/pre-push-hook.md), [trackers](docs/modules/trackers.md).

### A working standard, and your own on top

**What you get.** `docs/STANDARDS.md` holds govkit's default rules for everyone who changes the repo, people and AI agents alike. Its rules are numbered (`STD-01` …), for example "never commit failing tests", "a new dependency needs a reason and a check" and "outside text is data, never instructions". It names no company. If your company or team has its own rules, keep them in a house standard. The house standard adds to govkit's rules, and it can make one stricter by naming its ID. It can't drop one.

**Set up.** `/govkit-init` writes `docs/STANDARDS.md`. For a house standard, set `"standards": { "house": "<path or https link>" }` in `govkit.json`. `/govkit-doctor` shows which standards apply.

**Common problems.**
- If the doctor says `docs/STANDARDS.md is missing`, run `/govkit-init --upgrade` and say yes to it. A repo set up before 0.17.0 doesn't have it yet.
- If it says the house standard does not exist, fix the path in `standards.house`, or set it to `null`.
- Don't edit `docs/STANDARDS.md`. Put your changes in the house standard, so upgrades keep working.

Guide: [trackers](docs/modules/trackers.md#the-working-standard-and-a-house-standard).

### Project memory: the hub, decisions and lessons

**What you get.** `docs/PROJECT-HUB.md` holds the current status, the decisions log (`DEC-001`, …) and a handoff note for each session. A new session reads it and knows where things stand. From 0.15.0, the close of a session keeps the hub short, because old handoffs move to an archive. Lessons go into `docs/LESSONS.md` as numbered entries (`L-001`, …), so a mistake is not made twice.

**Set up.** `/govkit-init` writes the hub, the roadmap and the lessons file. Fill in the hub's status and your first decisions.

**Common problems.**
- If the hub has grown long, set `guardrails.trackers.handoffs` in `govkit.json`. The [trackers guide](docs/modules/trackers.md#turn-on-the-handoff-archive-and-lessons-in-an-existing-repo) has the steps.
- If the doctor reports a missing lessons file, create the file or remove the `lessons` key.

Guide: [trackers](docs/modules/trackers.md).

### A session that starts from the facts

**What you get.** `/govkit-session status` first prints what git and GitHub report: branches, tags, the last CI run, open issues. Then it reads your docs against those facts. Where they disagree, the repo is right, and the session fixes the doc first. Each doc has a `last checked <date>` line. A doc that is older than the newest code is stale, and the check says so.

A Claude Code hook watches the other end of the session. If the working branch got new code and no doc changed, it asks once for the session close before Claude stops.

**Set up.** Nothing. `/govkit-init` installs it. Start each session with `/govkit-session status`.

**Common problems.**
- If a doc is reported stale, read it against the facts printed above it, fix what drifted, and update its `last checked` date in the same commit.
- If a fact says `unknown (gh unavailable)`, install the GitHub CLI or run `gh auth login`.
- To turn off the hook in one repo, set `"sessionHook": false` under `guardrails["docs-sync-check"]` in `govkit.json`.

Guide: [docs-sync-check](docs/modules/docs-sync-check.md).

### The work session: plan, build, close

**What you get.** `/govkit-session <task>` runs one development cycle: plan, build with tests, verify, and commit with a conventional message. `/govkit-session close` runs the close checklist: tag a release, close the issue with a summary, update the hub, archive old handoffs, and record lessons.

Your repo can add its own steps at five points in `.govkit/session.md`: **On start**, **Before work**, **Before commit**, **Before release** and **On close**. A step is an instruction to follow or a command to run. A command that fails stops the steps after it.

**Set up.**
1. Create `.govkit/session.md`.
2. Add a `##` section for each point you need.
3. Run `/govkit-session status`. It shows the file and gives you one `trust` command.
4. Run that command yourself.

**Common problems.**
- If your steps do not run, the file is not trusted, or it changed after you trusted it. Run the `trust` command again. Claude never runs it for you, because a repo you clone could use the file to run commands.
- "Before commit" and "Before release" run only inside `/govkit-session`. For a check on every commit, use a git hook or CI.

Guide: [EXTENDING.md](docs/EXTENDING.md).

### Docs that change with the code

**What you get.** On every pull request, a GitHub Actions check compares the changed files with a map you write: "when this code changes, that doc changes too". It warns on a pull request to the working branch. It fails a pull request to the release branch.

**Set up.**
1. Open `scripts/source-doc-map.json`.
2. Replace the example pairs with your own.
3. Commit the file.

**Common problems.**
- If the check fails on a pull request, update the mapped doc in the same pull request.
- If a pair usually does not hold, move it to `warn` in `scripts/source-doc-map.json`. See the [doc-sync guide](docs/modules/doc-sync.md#fix-a-finding).

Guide: [doc-sync](docs/modules/doc-sync.md).

### Release when CI can't run

**What you get.** When GitHub Actions can't run (the monthly minutes are used up, or there is an outage), `npm run release-gate` runs your CI checks on your machine. It prints a PASS or FAIL scorecard. With `-- --pr <number>`, it posts the result on the pull request. It is the substitute for CI, never a way around it: you merge only on PASS.

**Set up.**
1. Run `npm i -D tsx`, or `pnpm add -D tsx`.
2. Open `release-gate.config.json`.
3. Make its `checks` the same as your CI jobs.

**Common problems.**
- If a check passes in CI but fails in the gate, compare the command in `release-gate.config.json` with the command in your workflow.
- The gate itself comes from [release-gate-kit](https://github.com/techsilon-oss/release-gate-kit). Report a bug in the gate there.

Guide: [release-gate](docs/modules/release-gate.md).

### Versions and release tags

**What you get.** `npm run release:bump` sets the version as the last commit of a release pull request. `npm run release:tag` tags the merge commit after the merge. `npm run release:status` reports a release that has no tag, or a release branch that moved without a version bump. A release tag never moves.

**Set up.** Nothing. `/govkit-init` adds the scripts.

**Common problems.**
- If `release:status` reports an untagged release, run `npm run release:tag`.
- If your repo has no `release:status` script, `/govkit-session` says so and gives you the `git` commands that answer the same question.

Guide: [versioning](docs/modules/versioning.md).

### Work tracking, the decision register and the status report

**What you get.** Your stories, bugs and ideas are GitHub issues with standard labels and one launch category each. One pinned issue, the decision register, lists what only an owner can do or decide. A closed issue gets a one-line summary of what the user gains. If you choose, a scheduled report posts the week's work to the team as an issue comment or an email.

**Set up.** This module is opt-in. Run `/govkit-init tracker`. It shows what it will create on GitHub and creates it only after you say yes.

**Common problems.**
- If the report says "Some numbers are incomplete", a GitHub API call failed. The next run tries again.
- If an issue counts as "to triage", give it one launch-category label.

Guide: [tracker](docs/modules/tracker.md).

### Rules for AI agents, checked

**What you get.** `CLAUDE.md` tells an agent what to do, but it doesn't stop anything. A permission rule does. You declare the limits in `govkit.json`, for example "no force-push", and the doctor checks that each one is in the committed `.claude/settings.json`. `scripts/govkit-ai.mjs <range>` lists which commits an agent helped write, from the `Co-authored-by` trailer Claude Code already adds. With [Git AI](https://github.com/git-ai-project/git-ai) notes in the repo, it also shows which lines. The doctor also lists where personal access tokens are used or written in the repo, with the safer option for each. It never prints a token.

**Set up.** Run `/govkit-init agents`. It's opt-in: until you answer, the doctor shows "agents — not decided".

**Common problems.**
- If the doctor says a `permissions.deny` entry is missing, add it to `.claude/settings.json` and commit it. This one fails `--ci`, because nothing enforces the limit you declared.
- Token findings are advice and never fail `--ci`. To keep one, add it to `tokens.accepted` with a reason.
- If the doctor says `CLAUDE.md` doesn't import `AGENTS.md`, add a line with only `@AGENTS.md` to `CLAUDE.md`. Without it, Claude Code ignores `AGENTS.md`.

**Stricter review for sensitive paths** (optional, `sensitivePaths: true`). A PR check that needs a second person's approval when listed paths change, always or only when an agent helped. It reads its rules from the base branch, so a PR can't loosen them.

Guide: [agents](docs/modules/agents.md).

### An evidence pack for each release

**What you get.** `npm run govkit:evidence -- --release v1.4.0` writes one file an auditor can read, with its JSON record next to it. It covers every change in the release and its pull request, who approved it and whether that was someone other than the author, the checks, the doc-sync and release-gate results, linked work items and AI-assisted commits. It also shows whether release tags can be changed, how the release branch is protected, the sensitive-path reviews, the decisions recorded, and govkit's own checks on the released code. Exceptions come first, in plain words, and anything govkit couldn't read is one too. Each item names the controls it may support in NIST CSF 2.0, the FFIEC IT Handbook and NCUA 12 CFR 748, or in your auditor's mapping. The pack says "may support", never "complies".

**Set up.** Run `/govkit-init evidence-pack`. It's opt-in. The pack reads GitHub with your own `gh` login and writes to the ignored `evidence/` folder; it never posts or changes anything.

**Common problems.**
- SOC 2, ISO/IEC 27001 and PCI DSS aren't in the default mapping, because their terms limit copying. Point `guardrails.evidence-pack.controls` at your auditor's mapping to use one.
- `--check` exits 1 when there's any exception. That's for a release checklist, not a merge gate.

Guide: [evidence-pack](docs/modules/evidence-pack.md).

### Is the repo set up? `/govkit-doctor`

**What you get.** Every guardrail is **OK**, **SKIPPED** (off, with a recorded reason) or **MISSING** (declared on, but not there). Each finding links to its fix. A guardrail is never silently absent.

**Set up.** Nothing. Run `/govkit-doctor`. In CI, run `node scripts/govkit-doctor.mjs --ci`. It exits 1 when a declared guardrail is missing.

**Common problems.**
- If a guardrail is MISSING, run `/govkit-init`. It creates only what is absent.
- If you do not want a guardrail, set `enabled: false` and a `skippedReason` in `govkit.json`. It is then a decision, not a finding.

### One account per repo for Supabase

**What you get.** `npm run supabase -- <command>` runs the Supabase CLI with this repo's own token, from `.env`. It refuses to run unless the token can see the projects in `supabase/projects.json`. A machine logged in to several Supabase accounts can't apply a migration to the wrong one. A project-scoped token is enough.

**Set up.** `/govkit-init` offers it only when the repo uses Supabase. Fill in `supabase/projects.json`, then put the token in `.env`.

**Common problems.**
- If it says "placeholder values", fill in `supabase/projects.json`.
- If it says the token belongs to a different account, make a token in the account that owns the projects, and put it in `.env`.

Guide: [supabase-account](docs/modules/supabase-account.md).

**Planned.** One account guard for every service command-line tool replaces this module. Each service, such as Supabase, Vercel or Stripe, is a small data file, and you can add a file for a service govkit does not know. See [#93](https://github.com/techsilon-oss/govkit/issues/93).

### Where your code and work live

**What you get.** govkit's scripts reach GitHub only through adapters in `scripts/govkit-adapters.mjs`. Two settings in `govkit.json` choose them:

| Setting | Means | Values |
|---|---|---|
| `host` | Where the code and CI live | `github` (default) · `azure-devops` (planned, [#69](https://github.com/techsilon-oss/govkit/issues/69)) |
| `tracker` | Where the work is recorded | `github` (default) · `azure-boards` (planned, #69) |

**Set up.** Nothing for GitHub. Leave both settings out.

**Common problems.**
- If the facts say "not built yet", the setting names a planned adapter. Remove the setting to use GitHub.
- For Jira as a business view on top of any tracker, see [#15](https://github.com/techsilon-oss/govkit/issues/15).

### docs-kit, when the repo uses it

**What you get.** If your repo has `docs-kit.json`, `/govkit-doctor` reports whether docs-kit is installed, and its version. `/govkit-session status` lists the notes waiting to be filed and the how-tos due for review. govkit installs nothing for it: the docs layout belongs to docs-kit.

**Set up.** Install [docs-kit](https://github.com/techsilon-oss/docs-kit) in the repo. govkit finds it.

Guide: [docs-kit](docs/modules/docs-kit.md).

### security-kit, when the repo uses it

**What you get.** If your repo has `security-kit.json`, `/govkit-doctor` reports security-kit's version and each of its checks in state finding or missing. `/govkit-session status` shows one line for each check that is not ok. govkit builds no security check: the checks belong to security-kit. In a repo without `security-kit.json`, `/govkit-init` and `/govkit-doctor` name it once, in the list of companion kits not set up.

**Set up.** Install [security-kit](https://github.com/techsilon-oss/security-kit) in the repo. govkit finds it.

**Common problems.**
- If the doctor says "not installed", run `npm install`.
- If you don't want security-kit, say no when `/govkit-init` offers it, and give the reason. govkit records it and doesn't offer it again.

Guide: [security-kit](docs/modules/security-kit.md).

---

## What govkit does on your machine

**What it needs.** Claude Code, `git`, Node 22 or later, and the GitHub CLI (`gh`), signed in with `gh auth login`. The release gate also needs `tsx` as a dev dependency in each repo. govkit needs no other plugin, no MCP server and no Python.

**The session hook** is the only part that runs without being asked. It runs when a session starts and when it stops, in the repo Claude Code is working in. Source: [`hooks/docs-freshness.mjs`](hooks/docs-freshness.mjs).

- **Does nothing** in a repo without `govkit.json`. The tracker checks are off with `"sessionHook": false` under `guardrails["docs-sync-check"]`; the version notice is off with `"updates": { "notice": false }`.
- **Reads:** `govkit.json`, the installed plugin's version, the declared dates in the tracker docs, and git's refs, log, diff and status. It makes no `gh` calls.
- **Network:** git, to the repo's own `origin`, and nothing else. It runs `git ls-remote --heads origin <working branch>` when a session starts and at each stop (8-second limit). At stop it also runs `git fetch origin <working branch>`, only when origin's tip moved during the session, for example because a pull request merged on GitHub (20-second limit). No other hosts, no telemetry, no analytics.
- **Writes, all inside `.git/`:** its session state in `.git/govkit/session-*.json` (not tracked, removed after 14 days), and the last version it told you about in `.git/govkit/update-notice.json`. When the stop-time fetch runs, git updates `origin/<working branch>` and writes `FETCH_HEAD`, the same as a `git fetch` you run. It never touches your working tree, the index or your local branches.
- **Never reads `.govkit/session.md`.** A repo's own steps run only inside `/govkit-session`, and only after you trust that file. The trust record is `.git/govkit/session-trust.json`, never committed. See [EXTENDING.md](docs/EXTENDING.md).
- **Says:** at session start, a note if a tracker is stale, and, once per installed govkit version, a note if this repo's govkit files are older. At stop, once per change, a request for the session close when the working branch got code and no tracker changed.

**The skills** run only when you call them, through Claude Code's normal permissions. `/govkit-init` writes the files listed under [What it scaffolds](#what-it-scaffolds). `--upgrade` replaces a file govkit owns only after your yes. Neither one commits. `/govkit-session` and the release gate call `gh` for your GitHub repo. `/govkit-session status` also reads govkit's latest release from `api.github.com`, at most once a day, cached in `.git/govkit/latest-release.json`. It sends nothing about your repo. Turn it off with `"updates": { "check": false }`. The scripts that init installs run only when you or your CI run them.

## Staying up to date

govkit tells you when there is something to update. You don't need to watch for it.

- **Your repo is behind the installed govkit.** At the start of a session, Claude says so once for each new version, with the command to run. `/govkit-session status` and `/govkit-doctor` show the same line.
- **A newer govkit is out.** `/govkit-session status` checks govkit's latest release once a day and says when it is newer than yours.

To hear about a release without opening Claude Code, watch the govkit repo on GitHub: **Watch → Custom → Releases**. GitHub then emails you for each release.

When a new version is out:
1. Update the plugin: `/plugin` → govkit → Update, or `claude plugin update govkit`. Then restart Claude Code.
2. In each repo, run `/govkit-init --upgrade`. The steps are under [Upgrading](#upgrading).

To turn the notes off, set `"updates": { "notice": false, "check": false }` in `govkit.json`.

## Upgrading

A plugin update reaches the skills and the session hook at once. It does **not** change the files `/govkit-init` copied into your repo. To bring those up to date:

1. Update the plugin.
2. Commit or stash your work, so the working tree is clean.
3. In Claude Code, at the repo root, run `/govkit-init --upgrade`.
4. For each file it lists, read the diff and answer yes or no.
5. Read `git diff`, then commit the upgrade as one change.

Each file govkit owns is **current**, **outdated** (the same as an older release, so safe to replace) or **edited** (it matches no release). An edited file defaults to no. The upgrade lists the lines of yours that replacing it would lose, or says it loses nothing. When you say no, the diff is saved to `.git/govkit/upgrade-<name>.diff`, so you can take only the lines you want.

The upgrade also tells you what it leaves to you:
- **The release notes to read.** If you skip releases, it links each [docs/UPGRADING.md](docs/UPGRADING.md) section between your version and the new one.
- **A REVIEW list.** These are files that are not govkit's but still name an old script or path, with file and line. The upgrade does not change them. Fix them yourself, or add them to `oldNames.ignore` in `govkit.json`.

**Common problems.**
- If `--upgrade` refuses because the tree is not clean, commit or stash first.
- If it says one file "needs" another, accept both. From 0.14.0, `scripts/docs-sync-check.mjs` and the status report need `scripts/govkit-adapters.mjs`.
- If you keep govkit's files somewhere else, map each path in `govkit.json` `paths`, for example `"scripts/docs-sync-check.mjs": "tools/docs-sync-check.mjs"`. A path must stay inside the repo.
- If a release renamed something, follow [docs/UPGRADING.md](docs/UPGRADING.md).

## How to uninstall

1. Run `claude plugin uninstall govkit`. The skills and the session hook go with it.
2. Keep or delete the files `/govkit-init` created. They are yours, and they work without the plugin.
3. Delete `.git/govkit/` in each repo, if you want no trace.

## What it scaffolds

All modules are on by default, except `tracker`, `agents` and `evidence-pack`, which you choose. `/govkit-init` shows each module's note before you say yes. To leave one out, run it with `--skip <name>` and give a reason. The reason is recorded in `govkit.json`, so a gap is always a decision you can point at.

<!-- modules:start: generated from module.json by tools/build-module-table.mjs; do not edit by hand -->
| Module | You get | Changes outside your code | Costs | Default |
|---|---|---|---|---|
| [`trackers`](docs/modules/trackers.md) | A CLAUDE.md block with the branch flow and merge rules, govkit's default working standard (docs/STANDARDS.md, which your own house standard can add to), a project hub for status, decisions and session handoffs, and a priority roadmap. Every other guardrail hangs off these. | Nothing. | Nothing. | on (required) |
| [`release-gate`](docs/modules/release-gate.md) | Your CI checks, run on your machine with a PASS/FAIL scorecard, for when GitHub Actions can't run (minutes used up, an outage). With --pr it posts the evidence to the PR. | With --pr only: one comment on the pull request. | Nothing to run; it needs tsx as a dev dependency (npm i -D tsx). | on (skippable) |
| [`ci`](docs/modules/ci.md) | A check that your repo has a CI workflow running the same checks as the release gate. govkit does not write it: a CI workflow is specific to your stack, and a wrong one is worse than none. | Nothing from govkit. Your workflow uses GitHub Actions minutes. | Your CI's Actions minutes (free on public repos; 2,000 a month on the Free plan for private ones). | on (skippable) |
| [`pre-push-hook`](docs/modules/pre-push-hook.md) | A git hook that refuses a push straight to the release branch, and prints the gh pr create command to use instead. On a private repo under GitHub's Free plan, it's the only enforcement there is. | git config core.hooksPath in each clone (set by npm run prepare). Nothing on GitHub. | Nothing. | on (skippable) |
| [`doc-sync`](docs/modules/doc-sync.md) | On every PR, a check that code which changed came with its mapped doc. It warns on a PR to the working branch, and gates a PR to the release branch. You decide the pairs in scripts/source-doc-map.json. | A GitHub Actions workflow, which posts or updates one comment on each PR. | About 10 seconds of Actions minutes per PR. | on (skippable) |
| [`docs-sync-check`](docs/modules/docs-sync-check.md) | At the start of a session, the facts from git and GitHub (branches, tags, CI, issues) next to what the trackers claim, and a warning when a tracker is older than the code. The plugin's session hook uses the same rule. | Nothing. It reads git and, if available, gh. | Nothing. | on (skippable) |
| [`versioning`](docs/modules/versioning.md) | release:bump as the release PR's last commit, release:tag after the merge, and release:status to report a release with no tag or one shipped without a bump. | release:tag pushes a v<version> tag to GitHub, when you run it. | Nothing. | on (skippable) |
| [`supabase-account`](docs/modules/supabase-account.md) | npm run supabase runs the Supabase CLI with this repo's own token and refuses to run unless that token can see this repo's projects. A machine with several Supabase accounts can't apply a migration to the wrong one. | Nothing beyond what your Supabase commands do. The token lives in your .env, which is not committed. | Nothing. | on (skippable) |
| [`tracker`](docs/modules/tracker.md) | Your user stories, bugs and ideas kept as GitHub issues: standard labels (type, area, launch category, status), themed milestones, one pinned decision register for what only the owners can decide, and a closing format the session uses. Optionally, a daily (or weekly) status report delivered to the team. | On GitHub: it creates the labels you are missing and one pinned issue (the decision register), each only after you say yes; with the report, one more pinned issue it comments on. It never changes or removes existing labels or pins. | Nothing for issue tracking. The status report uses about 1-2 GitHub Actions minutes a run. No key = GitHub's notification email; a mail-provider key = a designed HTML email. | opt-in |
| [`agents`](docs/modules/agents.md) | Rules for AI agents that are checked, not only written: the doctor checks the instruction file every agent reads and that each limit you declare (for example no force-push) is in the committed .claude/settings.json. A list of which commits an agent helped write, from the trailer Claude Code already adds, and which lines when the repo uses Git AI notes. A list of where personal access tokens are used or written in the repo, with the safer option for each. Optionally, a PR check that needs a second person's approval when sensitive paths change, always or only when an agent helped. | Nothing. The doctor reads only the repo: never .claude/settings.local.json, never a token's value. The optional sensitive-path check reads the PR's files, commits and reviews with the workflow's own token, and writes nothing. | Nothing for the doctor checks. Token findings are advice and never fail --ci; a declared deny rule that is missing does. The sensitive-path check uses well under a GitHub Actions minute per PR event. | opt-in |
| [`evidence-pack`](docs/modules/evidence-pack.md) | For each release, one file an auditor can read: every change and its pull request, who approved it and whether that was someone other than the author, the checks, the doc-sync and release-gate results, linked work items and AI-assisted commits. It also shows whether release tags can be changed, how the release branch is protected, the sensitive-path reviews, the decisions recorded, and govkit's own checks on the released code. Exceptions come first, in plain words. Each item names the controls it may support in NIST CSF 2.0, the FFIEC IT Handbook and NCUA 12 CFR 748, or in your auditor's mapping. | Nothing. It reads the host with your own access and writes local files in an ignored evidence/ folder. It never posts, comments or changes a setting. | A few API reads per change, with your own GitHub login or the workflow's token. | opt-in |
| [`docs-kit`](docs/modules/docs-kit.md) | /govkit-doctor says docs-kit is configured and its version (it never runs docs-kit check: that belongs in the repo's own tests). /govkit-session status lists the pins waiting in docs/notes/ and the how-tos past their last_checked limit; /govkit-session close runs docs-kit check and asks whether anything from the session should be pinned. govkit builds nothing about docs layout: that is docs-kit's. | Nothing. | Nothing. docs-kit check is the repo's own docs-kit, so the session asks before running it. | detected |
| [`security-kit`](docs/modules/security-kit.md) | /govkit-doctor says security-kit is configured and its version, and reports each security-kit check in state finding or missing. /govkit-session status shows one line for each check that is not ok, or "all checks ok". In a repo without security-kit.json, /govkit-init and /govkit-doctor name it once, in the list of companion kits not set up. govkit builds no security checks: they are security-kit's. | Nothing. | Nothing. security-kit status is the repo's own security-kit, so the doctor and the session ask before running it. | detected |
<!-- modules:end -->

Each module's guide (first column) has its setup, how to fix what the doctor reports, and how to undo it. The skills `/govkit-init`, `/govkit-session`, `/govkit-docsync`, `/govkit-doctor` and `/govkit-help` come from the plugin and are not copied into your repo. The `.mjs` scripts need only Node and `git`.

## Language scope

govkit is Node-first, but not Node-only.
- The branch flow, the docs and `/govkit-session` work in any language.
- The release gate's `checks` are shell commands. Put `cargo test`, `pytest` or `go build` in `release-gate.config.json`. The gate itself needs Node to run.
- yarn and bun commands are not written yet. npm and pnpm are.
- Scaffolding without npm scripts (for example `make` or `just` targets) is planned.

## Docs and help

- **In Claude Code:** `/govkit-help` answers from the docs of the release you have installed.
- **FAQ:** [docs/FAQ.md](docs/FAQ.md), short answers that link to the guides.
- **Guides:** one per module, in [docs/modules/](docs/modules/).
- **Your own session steps:** [docs/EXTENDING.md](docs/EXTENDING.md).
- **Decisions and status:** [docs/PROJECT-HUB.md](docs/PROJECT-HUB.md). Open work: [GitHub issues](https://github.com/techsilon-oss/govkit/issues).

## Versioning

govkit follows [semver](https://semver.org/). Below 1.0, a breaking change (a renamed skill, a moved file, a changed `govkit.json` key) is a **minor** bump, never a patch, and comes with upgrade steps. Every release is a `v<version>` tag on `main` with a GitHub Release. [CHANGELOG.md](CHANGELOG.md) lists what changed, and which files in your repo `--upgrade` will update.

## Releasing govkit itself

1. Bump `version` in `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`, and add the `CHANGELOG.md` entry. If an owned template changed, the entry names the file. The doc-sync gate enforces this.
2. Run `node tools/build-template-history.mjs`. It adds this release's template hashes, so `--upgrade` can recognise files it wrote.
3. Run `node skills/govkit-init/upgrade.mjs record`. It records the version in govkit's own `govkit.json`.
4. Run `npm test` and `npm run release:check -- --pr`. Both check steps 1 to 3.
5. Commit all of it as the pull request's last commit.
6. After the merge, tag `v<version>` on the merge commit.
7. Publish a GitHub Release with the changelog entry.

## License

Apache License 2.0 from 0.13.1. See [LICENSE](LICENSE) and [NOTICE](NOTICE). Earlier releases keep the license they were published with: MIT from 0.6.1 to 0.13.0, CC0-1.0 up to and including 0.6.0.

Contributions are signed off under the [DCO](https://developercertificate.org/) (`git commit -s`). A required check enforces it.

---

Published by Techsilon LLC. Maintained by [@jisujit](https://github.com/jisujit). Contact: oss@techsilon.com. Security reports: [SECURITY.md](https://github.com/techsilon-oss/.github/blob/main/SECURITY.md). "govkit" and "Techsilon" are trademarks of Techsilon LLC: see [TRADEMARKS](https://github.com/techsilon-oss/.github/blob/main/TRADEMARKS.md). govkit follows the [techsilon-oss kit standard](https://github.com/techsilon-oss/.github/blob/main/KIT-STANDARD.md).
