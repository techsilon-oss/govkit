# Module: agents

The short version is this module's note in [`module.json`](../../module.json), which `/govkit-init` shows before you say yes. This guide has the detail. The design is in [docs/design/ai-agent-governance.md](../design/ai-agent-governance.md).

## What you get
- **Rules for agents that are checked.** `CLAUDE.md` tells an agent what to do, but it doesn't stop anything. A permission rule in `.claude/settings.json` does. You declare the limits in `govkit.json`, and the doctor checks that each one is in the committed settings file.
- **Which commits an agent helped write.** `scripts/govkit-ai.mjs <range>` lists each commit in a range and marks the ones with an AI `Co-authored-by` trailer. Claude Code adds that trailer already.
- **Where personal tokens are used.** The doctor lists the workflows, scripts and agent config files that use or contain a personal access token, with the safer option for each.
- **One instruction file.** In every repo, the doctor warns when `AGENTS.md` and `CLAUDE.md` both exist and `CLAUDE.md` doesn't import `AGENTS.md`.

- **Stricter review for sensitive paths** (optional). A PR check that needs a second person's approval when certain paths change, always or only when an agent helped.

Part of [#66](https://github.com/techsilon-oss/govkit/issues/66).

## What it changes outside your repo
Nothing. The doctor reads only the repo. It never reads `.claude/settings.local.json`, which is personal, and it never prints a token's value.

## Cost
Nothing.

## Set up
Run `/govkit-init agents`. It asks:
1. Which file your agents read: `CLAUDE.md` (the default), or `AGENTS.md` imported by `CLAUDE.md`.
2. Which limits to declare in `deny`. For example, `Bash(git push --force*)` and `Bash(npm publish*)`. On a yes, it adds them to `.claude/settings.json` too.
3. Which `Co-authored-by` values mark an AI commit. The default is Claude Code's `noreply@anthropic.com`. Add the markers of other agents your team uses.

It writes `scripts/govkit-ai.mjs` and sets `guardrails.agents.enabled` to `true`.

### Which commits an agent helped write
```bash
node scripts/govkit-ai.mjs main..HEAD          # this branch
node scripts/govkit-ai.mjs v1.2.0..v1.3.0      # one release
node scripts/govkit-ai.mjs v1.2.0..v1.3.0 --json
```
The trailer says "an agent helped with this commit". It doesn't say which lines. A person can remove it, and other agents mark commits in other ways. So the marker list is a setting.

### Git AI notes
[Git AI](https://github.com/git-ai-project/git-ai) records which lines an agent wrote, as git notes under `refs/notes/ai`. When a repo has them, `govkit-ai.mjs` reads each commit's note too, and shows its AI lines, human lines, and the agent's tool and model. govkit only reads the notes and never writes them. It reads format v3 (`schema_version` `authorship/3.*`). A note in another format is reported as "unknown-format", never guessed. Lines no key names are untracked, and aren't counted either way.

Notes are local until fetched: `git fetch origin 'refs/notes/ai:refs/notes/ai'`.

**Notes lost at merge.** A squash or rebase merge done on GitHub writes new commits, and those have no notes, unless Git AI's CI step rewrites them. When this clone has notes and the repo allows squash or rebase merges, the doctor says so. It's advice only. Fix it with Git AI's CI step, or allow only merge commits.

### One instruction file
Claude Code reads `AGENTS.md` only when there is no `CLAUDE.md`, or when `CLAUDE.md` has a line with only `@AGENTS.md`. With both files and no import, Claude Code reads only `CLAUDE.md`, and gives no error. govkit's rules block stays in `CLAUDE.md`. A later release will offer to move it to `AGENTS.md` (D-004).

### Tokens
govkit's stance: **warn, don't block**. A long-lived personal token can do anything its owner can, and it outlives the task it was made for. The doctor reports, by file and line:

| Where | What it reports | The safer option |
|---|---|---|
| `.github/workflows/*.yml` | no top-level `permissions:` block | set the least the workflow needs, such as `permissions: { contents: read }` |
| `.github/workflows/*.yml` | a secret whose name suggests a personal token (`GH_PAT`, `PERSONAL_TOKEN`) | the workflow's own `GITHUB_TOKEN` with the least permissions, or a GitHub App token. If a person's token is needed, a fine-grained one with an expiry. |
| `.mcp.json`, `.claude/settings.json` | a token written in the file | rotate it now, then read it from the environment |
| `.mcp.json`, `.claude/settings.json`, `package.json` scripts | a variable that names a personal token | the user's own short-lived sign-in (`gh auth`) |

The names that suggest a personal token are `guardrails.agents.tokens.secretNames`. A name matches on whole parts: `PAT` matches `GH_PAT`, not `DEPLOY_PATH`.

These findings are advice. They **never fail `--ci`**. To keep one on purpose, add it to `tokens.accepted` with a reason: `{ "at": ".github/workflows/release.yml:12", "reason": "the release needs a person's token until the App is set up" }`. The doctor then shows it as accepted. Finding secrets leaked in git history is the job of your host's secret scanning.

### Stricter review for sensitive paths
Some paths need a second person, such as payments code, migrations or the CI workflows. Some need one only when an agent helped write the change. CODEOWNERS can't tell the difference, so this check can.

Turn it on with `guardrails.agents.sensitivePaths: true`. `/govkit-init agents` asks, and then writes:
- `scripts/govkit-sensitive.mjs`, the checker;
- `.github/workflows/govkit-sensitive-paths.yml`, which runs the checker on every PR and again on every review;
- `scripts/sensitive-paths.json`, your rules. It's written once from `sensitive-paths.example.json`, and after that it's yours: `--upgrade` never touches it.

```json
{ "rules": [
  { "id": "billing", "paths": ["src/billing/**"], "when": "ai", "reviewers": ["a-login", "my-org/payments"], "severity": "gate" },
  { "id": "migrations", "paths": ["db/migrations/**"], "when": "any", "reviewers": [], "severity": "gate" }
] }
```

| Key | Meaning |
|---|---|
| `paths` | globs, as in `source-doc-map.json`: `**` matches any path, `*` matches within one folder |
| `when` | `ai`: only when a commit in the PR is AI-assisted (the trailer above). `any`: always |
| `reviewers` | logins or `org/team`. The rule passes when one of them approved the PR's **last commit**, and isn't its author. Empty: anyone but the author |
| `severity` | `gate` fails the check. `warn` only reports |

How it decides:
- A rename counts both paths.
- Each reviewer's latest decision counts. A later "changes requested" cancels their approval, and an approval of an older commit doesn't count.
- **The rules and the checker come from the base branch, never from the PR**, so a PR can't loosen its own rules. A change to the rules applies once it's merged. Keep a rule for the rules file and the workflow; the example has one.
- **If GitHub can't be read, the check fails.** A list that wasn't read might hide a matching file or a missing review.
- The workflow's own token can't read team membership. A team in `reviewers` is then reported as "couldn't check" and doesn't count. List logins instead, or run the check with a GitHub App token that can read members.

To make the check required, add **Sensitive paths** to the branch's protection rules.

## Fix a finding

### "agents — not decided (opt-in)"
Run `/govkit-init agents` to turn it on, or set `guardrails.agents.enabled` to `false` with a `skippedReason`.

### "missing .claude/settings.json permissions.deny entry …"
A limit you declared isn't in the committed settings file, so nothing enforces it. Add the entry to `permissions.deny` in `.claude/settings.json` and commit the file. Or remove it from `deny` in `govkit.json`. This finding fails `--ci`.

### "missing CLAUDE.md (guardrails.agents.instructionFile)"
The file your agents read doesn't exist. Create it, or point `instructionFile` at the right one.

### "AGENTS.md and CLAUDE.md both exist, and CLAUDE.md doesn't import AGENTS.md"
Add a line with only `@AGENTS.md` to `CLAUDE.md`.

### "missing scripts/sensitive-paths.json" (or the checker, or its workflow)
`sensitivePaths` is on, but a file it needs isn't there. Run `/govkit-init --upgrade` for the checker and the workflow. Copy `sensitive-paths.example.json` from govkit's templates for the rules. Or set `sensitivePaths` to `false`.

### The "Sensitive paths" check fails on a PR
Its summary names the rule, the files, and whose approval is missing. Ask one of them to approve the PR's last commit; the check runs again on the review. A new commit after the approval needs a new approval.

### A token finding
Follow the arrow line: it names the safer option. If you keep it, add it to `tokens.accepted` with a reason.

## Undo
Set `guardrails.agents.enabled` to `false` with a `skippedReason` in `govkit.json`, and delete `scripts/govkit-ai.mjs`. For the sensitive-path check only: set `sensitivePaths` to `false`, delete `scripts/govkit-sensitive.mjs`, `scripts/sensitive-paths.json` and the workflow, and remove the check from branch protection.
