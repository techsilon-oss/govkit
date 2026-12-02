# Design note: AI-agent governance (#66)

Status: draft for the owner's review. Written 2026-12-02 against govkit 0.14.0 (pinned).
Inputs: #66 and its research comment, #65 (kit family), #67 (evidence pack), `docs/research/products-2026-12.md`, DEC-003 to DEC-008.

This note answers the issue's first step: for each part, does govkit check it, or does a kit own it, and what evidence does it leave for the evidence pack (#67).

## Goal

A team that lets AI agents write code gets four answers from its own repo, with no GitHub App and no paid service:

1. **What may the agents do here?** The rules are written in one file that every agent reads, and govkit checks that the file is really read and that the declared limits are in place.
2. **Which changes did an agent write?** Each commit is marked "AI touched this" from the trailer Claude Code already writes. When the team uses Git AI, the pack also shows which lines.
3. **Did a person check AI changes to the risky parts?** The team lists its sensitive paths. An AI-marked change to one of them needs an approval from a named reviewer, or the PR check fails.
4. **Where could a token leak or outlive its owner?** govkit lists where workflows, scripts and agent config use personal access tokens, and says what to use instead.

Each answer is also a line in the evidence pack, so an auditor sees it per release.

## What govkit does, and what it leaves to others

| Part | govkit (core) | A kit (#65) | Left to another product |
|---|---|---|---|
| Rules for agents | Declares them in `govkit.json`; the doctor checks the instruction file, the import and the declared permission limits | none | Syncing agent files across tools (Sleuth Skills) |
| Record of AI-written changes | Reads the `Co-authored-by` trailer; reads Git AI notes v3 when present; warns when notes are lost | none | Writing line-level records (Git AI). govkit never writes `refs/notes/ai` |
| Stricter review for sensitive paths | The map file and the PR check (same shape as doc-sync) | The risk-and-compliance kit may later add risk scores per path | Org-wide review policy (the host's rulesets, CODEOWNERS) |
| Token hygiene | Lists token use in the repo's own workflows, scripts and agent config; advisory | Security kit (#71): secret-scanning results, org token inventory | Finding leaked secrets (the host's secret scanning); token expiry policy (the org's settings) |
| One instruction file | Offers `AGENTS.md`; checks that `CLAUDE.md` imports `@AGENTS.md` | none | none |

The line between core and kit: govkit checks what is **in the repo** and what changes **through the PR flow** it already sets up. A kit collects results from **other tools** (scanners, org settings) and is connected the docs-kit way: detected, offered, reported, never built by govkit (DEC-008, #65).

## Design

### 1. Rules for agents, declared and checked

Claude Code's docs say `CLAUDE.md` is context, not enforcement; a permission rule or a `PreToolUse` hook blocks an action. So govkit declares the limits in `govkit.json` and checks that the enforcing settings exist. It does not try to enforce them itself.

```jsonc
"agents": {
  "enabled": true,
  "instructionFile": "AGENTS.md",          // or "CLAUDE.md" (today's layout)
  "deny": ["Bash(git push --force*)", "Bash(npm publish*)"],   // must be in .claude/settings.json permissions.deny
  "markers": { "trailers": ["noreply@anthropic.com"] }         // see part 2
}
```

The doctor reports, per item:

- **OK**: the instruction file exists; each `deny` entry is in the committed `.claude/settings.json` `permissions.deny`.
- **MISSING**: a declared `deny` entry is absent. With `--ci`, this fails, like any declared guardrail that is absent.
- No `agents` entry: nothing is checked. The module is opt-in and undecided until the owner answers (a notice, never a failure; the same rule as `tracker` today).

The doctor reads `.claude/settings.json` only. It never reads `.claude/settings.local.json`, which is personal and not committed.

Evidence for the pack: the `agents` section, the doctor's result for it, and the sha256 of the instruction file at the release tag.

### 2. Record of AI-written changes

Two signals, read in this order. govkit reports which signal each answer came from.

**a. The trailer (zero install).** A commit is "AI touched" when a `Co-authored-by` trailer value matches one of `agents.markers.trailers`. git reads trailer keys without regard to case, and Claude Code writes `Co-authored-by`; govkit matches the key the same way. Read with `git log --format=%(trailers:key=Co-authored-by,valueonly)`, so no parsing of the message body.

Limits, stated in the pack: the trailer says "an agent helped with this commit", not which lines. A person can remove it. Other agents mark commits in other ways, so the list is a setting, not a built-in.

**b. Git AI notes, when present.** If `refs/notes/ai` exists (local, or on the remote through the host adapter), govkit reads the note of each commit in the format of Git AI spec v3.0.0:

- the attestation part (before the line that holds only `---`): a file path at column 0, then `  <key> <ranges>` lines;
- the metadata part: one JSON object. govkit reads it only when `schema_version` starts with `authorship/3.`. Any other value is reported as "unknown format", never guessed.
- `s_…::t_…` keys and bare 16-hex keys count as AI lines; `h_…` keys count as human lines; lines with no key are "no record".
- From `sessions`, govkit keeps `agent_id.tool` and `agent_id.model`. Prompt text is not in the note, and govkit stores none.

govkit only reads. Git AI keeps the notes correct through rebase, squash and amend.

**c. Warn when notes are lost.** A squash or rebase merge done on the host's server writes new commits without notes, unless Git AI's CI step rewrites them. govkit warns in two places:

- the doctor: the repo has `refs/notes/ai` and the host allows squash or rebase merges (host adapter: `mergeSettings()`). Advisory.
- the evidence pack: a merged PR whose head commits have notes, while its commit on the release branch has none. Listed as an exception: "AI line record lost at merge".

New code: `scripts/govkit-ai.mjs`, an owned template that imports `govkit-adapters.mjs`. Functions: `aiMarkers(range)`, `readNote(sha)`, `parseNoteV3(text)`, `notesLost(pr)`. Git calls go through `execFileSync("git", …)` without a shell, as in `govkit-docsync.mjs`.

Evidence for the pack, per commit: `ai: true | false`, `signal: "trailer" | "git-ai-notes" | "none"`, and with notes: AI lines, human lines, no-record lines, agent tool and model.

### 3. Stricter review for sensitive paths

A map file like `scripts/source-doc-map.json`, with the same glob rules (`**` any path, `*` no slash):

```json
{
  "rules": [
    { "id": "payments", "paths": ["src/billing/**"], "when": "ai", "reviewers": ["org/payments-owners"], "severity": "gate" },
    { "id": "migrations", "paths": ["db/migrations/**"], "when": "any", "reviewers": ["dba-login"], "severity": "gate" },
    { "id": "workflows", "paths": [".github/workflows/**"], "when": "ai", "reviewers": [], "severity": "warn" }
  ]
}
```

- `when`: `"ai"` means the rule applies only when a commit in the PR is AI-marked (part 2); `"any"` means always.
- `reviewers`: logins or teams. The rule passes when at least one of them approved the PR's last commit, and that person is not the PR's author. An empty list means "any approval from someone other than the author".
- `severity`: `gate` fails the check; `warn` comments only.

Where it runs: its own workflow, `govkit-sensitive-paths.yml`, job `Sensitive paths`, on `pull_request` and `pull_request_review`. (Built in 0.21.0 as a separate workflow, not a job in the doc-sync one: it has other triggers, and it checks out the base branch so a PR can't loosen its own rules.) The doc-sync runner stays git-only; this rule needs the reviews, so it reads them through the host adapter (new operations: `prReviews(number)`, `prCommits(number)`, `prFiles(number)`). With no map file, the job prints "no rules" and passes.

Why a gate and not only CODEOWNERS: CODEOWNERS cannot depend on "an agent wrote this". A repo that wants a rule for every change can still use CODEOWNERS; `when: "any"` covers the same case in one file that the pack can read.

Evidence for the pack, per PR: each rule that matched, `when`, the required reviewers, who approved, and `pass | fail | warn`. A PR merged with a failing rule (an admin bypass) is an exception.

### 4. Token hygiene

govkit reads only the repo. It cannot see a secret's value or its expiry date, so it reports **where** tokens are used and **what kind** they seem to be:

| Where | What the doctor reports |
|---|---|
| `.github/workflows/*.yml` | a secret whose name suggests a personal token (`PAT`, `GH_TOKEN`, `PERSONAL`, configurable); a workflow with no top-level `permissions:` block |
| scripts named in `govkit.json` and `package.json` scripts | reads of such variables from the environment |
| `.mcp.json`, `.claude/settings.json` | a token-like value written in the file, or an `env` entry that names a personal token |

Each finding names the file and line and the safer option, in this order: the workflow's own `GITHUB_TOKEN` with the least `permissions:`; a GitHub App installation token; a fine-grained token with an expiry date; for cloud deploys, workload identity (OIDC) instead of a stored key. A literal token in a file is reported as "rotate it now", but finding leaked secrets across history is the host's secret scanning, and the security kit's job (#71).

The findings are **advisory**: they never fail `--ci` by default (open question 3). A finding the team accepts is recorded in `govkit.json` `agents.tokens.accepted` with a reason, so the doctor shows it as a decision, not a finding, the same way a skipped guardrail works.

govkit's own templates already follow the rule: the status report uses `GITHUB_TOKEN`, and the Supabase wrapper uses a project-scoped token (0.14.0).

Evidence for the pack: the token findings and accepted items at the release tag.

### 5. One instruction file

Claude Code reads `AGENTS.md` only when there is no `CLAUDE.md`, or when `CLAUDE.md` imports `@AGENTS.md`. A repo with both files and no import gives Claude Code half its rules, with no error.

- `/govkit-init` offers `AGENTS.md` when `agents.instructionFile` is `AGENTS.md`, and adds the line `@AGENTS.md` to `CLAUDE.md` on a yes.
- The doctor: `AGENTS.md` and `CLAUDE.md` both exist, and `CLAUDE.md` does not import `@AGENTS.md`: a finding, with the one-line fix. This check runs in every repo with `govkit.json`, because the failure is silent.
- Where the govkit block lives is open question 2. Until it is decided, the block stays in `CLAUDE.md`.

Evidence for the pack: the instruction file's path and sha256 at the tag, and whether the import is present.

### Commands and files, in one place

| Item | Kind | Notes |
|---|---|---|
| `govkit.json` `agents` | setting | missing = module not set up, nothing checked |
| `scripts/govkit-ai.mjs` | owned template | imports `govkit-adapters.mjs`; `--upgrade` offers them together |
| `scripts/sensitive-paths.json` | repo file, not owned | written once from an example, like `source-doc-map.json` |
| `scripts/sensitive-paths.example.json` | template | |
| `.github/workflows/govkit-sensitive-paths.yml`, `scripts/govkit-sensitive.mjs` | owned templates | only with `agents.sensitivePaths: true`; CHANGELOG names them (doc-sync gate) |
| `govkit-adapters.mjs` | owned template | new host operations: `prReviews`, `prCommits`, `prFiles`, `mergeSettings`, `notesRef` |
| `npm run govkit:ai -- <range>` | script | prints the AI markers for a range; `--json` for the pack |
| `/govkit-doctor` | skill | the checks in parts 1, 2c, 4 and 5 |

No new skill. If one is needed later, its name starts with `govkit-` (DEC-005).

## How it is tested

`node --test`, Node built-ins and `git` only, in the style of the existing tests:

- **Trailers:** temp repos with commits that have `Co-authored-by` in mixed case, other co-authors, and none. The marker list is a setting.
- **Notes v3:** notes written with `git notes --ref=ai add`; the spec's example; a legacy 16-hex key; an unknown `schema_version` (reported, not parsed); a note with no `---` line (reported as malformed).
- **Notes lost:** a fake host adapter (`run` and `fetchImpl` are injectable, as in `adapters.test.mjs`) returns PR head commits with notes and a merge commit without.
- **Sensitive paths:** each `when`, reviewer match by login and team, self-approval refused, a review on an older commit not counted, no map file = pass.
- **Tokens:** fixture workflows with and without `permissions:`, PAT-like secret names, a literal token in `.mcp.json`, an accepted finding.
- **Instruction file:** both files without the import (finding), with it (OK), only one file (OK).
- **Doctor:** `--ci` fails only on a declared `deny` entry that is absent; token and notes findings never fail it.
- **Upgrade:** from 0.14.0, `--upgrade` offers the new files, refuses `govkit-ai.mjs` without the adapters, and changes nothing on a no.
- govkit runs all of it on itself (DEC-003); `govkit:doctor` and `upgrade.mjs check` stay clean.

## Rollout and upgrade

Nothing changes in a repo until its owner chooses.

- A plugin update changes no file in any repo. The doctor, which runs from the plugin, shows the new opt-in module as undecided: a notice, never a failure. The only new check that applies without an opt-in is the `@AGENTS.md` import (part 5), and it is a finding, not a `--ci` failure, in its first release.
- `/govkit-init --upgrade` offers each new or changed owned file with its diff, one at a time; edited files default to no and their diff is saved (README "Upgrading").
- `/govkit-init` asks once per module: agent rules, sensitive paths. A no is recorded with `enabled: false` and a reason.
- A missing `agents` setting means "not set up", so a `govkit.json` written before this release needs no edit (the DEC-008 pattern).
- Host operations are added to the GitHub adapter first. On a host not built yet, they answer `unsupported`, which the doctor and the pack show as "unknown", never as a pass (DEC-008).
- Order: (1) trailers and the instruction-file check; (2) notes v3 reading and the lost-notes warning; (3) sensitive paths; (4) token listing. Each can ship alone.

## Open questions

1. **Do sensitive-path rules ship in govkit core, or wait for the risk-and-compliance kit?**
   Options: (a) core, as part of the PR flow next to doc-sync; (b) a kit, with govkit only reading its result; (c) simplest: no rule engine, document CODEOWNERS plus "require code owner review", and read the result in the pack.
   Recommendation: (a). It is a change-management control on the flow govkit already sets up, and it reuses the doc-sync shape. Confidence: medium.
   Blocks: part 3 and its line in the evidence pack.

2. **Where does the govkit block live when a repo has `AGENTS.md`?**
   Options: (a) simplest: stays in `CLAUDE.md`; `AGENTS.md` holds the team's own rules; (b) moves to `AGENTS.md` so other agents read the branch and merge rules too; `CLAUDE.md` keeps only `@AGENTS.md` and Claude-only lines.
   Recommendation: (a) now, (b) as an offered move in a later `--upgrade`, after a test that the import carries the block. (b) changes every consumer's main instruction file, so it needs its own release note. Confidence: medium.
   Blocks: the `/govkit-init` text for part 5; nothing else.

3. **Can token findings ever fail `--ci`?**
   Options: (a) simplest: never; advisory only; (b) a repo opts in with `agents.tokens.failOn: "literal"` so a token written in a file fails; (c) every finding fails unless accepted.
   Recommendation: (a) in the first release, then (b). A govkit release must not turn a repo's CI red (the #61 rule), and name-based findings will have false positives. Confidence: high for (a) first.
   Blocks: part 4's exit codes.

4. **What is the default `when` for a sensitive-path rule?**
   Options: (a) `"ai"`, which is what #66 asks for; (b) `"any"`, because a removed trailer makes an AI change look human.
   Recommendation: no default: `when` is required in each rule, and the example file shows both. Then the owner of each repo makes the choice in the file that is reviewed. Confidence: medium.
   Blocks: the example file and the guide.
