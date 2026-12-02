# Market comparison for the planned stories (#68)

Checked 2026-12-02. Every row cites the page that was fetched. Where a page did not answer a question, the row says "not stated". Rows marked "(search)" come from search results, not a fetched page. Check those before you rely on them.

Pages that failed: `github.com/cursor/agent-trace` (404 on fetch, but search results cite the repo), `linearb.io/blog/ai-code-governance` (404), `github.com/faros-ai/faros-community-edition` (404), and the first Vanta help link (it was the Sentry article).

## 1. Git AI (named by the maintainer)

- **What it does.** A Git extension that records which lines an AI agent wrote, with agent, model and session. The record survives rebase, squash, cherry-pick, stash and amend. `git ai stats` shows the human and AI split per commit. A paid Teams version adds a prompt store, % AI by PR, team and repo, token spend per PR, rework in review, and links from incidents to AI sessions. You can self-host it or use their cloud. ([usegitai.com](https://usegitai.com), [docs](https://usegitai.com/docs))
- **How it collects.** Agent hooks, not detection. Git AI writes the hooks into each agent's config and checks them daily. For Claude Code it adds `PreToolUse` and `PostToolUse` hooks with matcher `Write|Edit|MultiEdit` to `~/.claude/settings.json`. Both run `git ai checkpoint claude --hook-input stdin`. ([Claude Code page](https://usegitai.com/docs/agents/claude-code)) Checkpoints are saved as small diffs under `.git/ai/`. At commit time they become one authorship log, which is attached as a git note. Git AI installs no git hooks and does not wrap git. The README says push and fetch keep the notes in sync, but it does not give the refspec. ([repo](https://github.com/git-ai-project/git-ai))
- **Open source.** The CLI is Apache-2.0, written in Rust, with about 3.0k stars. The Teams features are commercial. ([repo](https://github.com/git-ai-project/git-ai))
- **Ownership.** The site banner says "Git AI is now part of OpenAI". Press reports say the two founders joined the OpenAI Codex team in September 2026. The open-source repo is expected to continue. (search: [The New Stack](https://thenewstack.io/openai-hires-git-ai/))

### How Git AI records authorship (spec v3.0.0)

Source: [git_ai_standard_v3.0.0.md](https://raw.githubusercontent.com/git-ai-project/git-ai/main/specs/git_ai_standard_v3.0.0.md)

- Notes ref `refs/notes/ai`. Implementations must not use `refs/notes/commits`. Each commit has at most one note. Stashes use `refs/notes/ai-stash`. Remote copies kept for merging (`refs/notes/ai-remote/*`) stay local. (search)
- The note body has two parts, separated by a line that holds only `---`:
  1. **Attestations.** A file path at column 0. Under it, two-space-indented lines of `<key> <ranges>`, with ranges like `1-10,15-20` (1-indexed). Lines with no key are "untracked", meaning there is no provenance data for them.
  2. **Metadata.** One JSON object. It holds `schema_version: "authorship/3.0.0"`, `base_commit_sha` and `prompts` (all required), and optionally `git_ai_version`, `sessions` and `humans`.
- Keys:
  - `s_<14hex>::t_<14hex>` is a session and a trace. It resolves in `sessions`, and each session holds `agent_id {tool, id, model}`.
  - `h_<14hex>` is a human, taken from the committer identity. It resolves in `humans` as `"Name <email>"`.
  - A bare 16-hex key is the legacy format and resolves in `prompts`.
- Prompt text is not stored in the note. `messages` is forbidden. Prompts go to the paid prompt store, or `messages_url` points to them.
- Rewrite rules cover rebase, squash (the last session wins on overlapping lines), merge (only conflict-resolution lines are recorded), reset, cherry-pick, stash and amend.
- GitHub's web UI does not show notes. Read them with `git log --show-notes=ai`. (search)
- A squash or rebase merge done on the GitHub server loses the notes unless Git AI's CI Action or the Teams version rewrites them. ([docs](https://usegitai.com/docs))

Example from the spec, trimmed:
```
src/main.rs
  s_c9883b05a2487d::t_9f8e7d6c5b4a32 1-10,15-20
  h_31dce776f88375 35-40
---
{"schema_version":"authorship/3.0.0","base_commit_sha":"7734793b...","prompts":{},"humans":{...},"sessions":{...}}
```

**Related.** Agent Trace, from Cursor, is a draft spec for AI attribution. It defines JSON trace records with contributor types human, ai, mixed and unknown, and does not prescribe where they are stored. Thoughtworks put it in the "Assess" ring in April 2026. Its repo returned 404 when fetched, so these facts come from search. (search: [InfoQ](https://www.infoq.com/news/2026/02/agent-trace-cursor), [Thoughtworks](https://www.thoughtworks.com/radar/platforms/agent-trace))

## 2. AI-code attribution and AI-agent governance

| Product | What it does | How it collects | Open source | Link |
|---|---|---|---|---|
| Git AI | Line-level AI attribution in git | Agent hooks, then git notes `refs/notes/ai` | CLI yes (Apache-2.0), Teams no | [usegitai.com](https://usegitai.com) |
| Agent Trace | Draft format for AI attribution records | Format only; does not prescribe storage | Open spec | (search) [InfoQ](https://www.infoq.com/news/2026/02/agent-trace-cursor) |
| LinearB gitStream | YAML rules in the repo that route, label and approve PRs. Has rules that label PRs as Copilot, Claude Code or Cursor (one detects Claude as commit co-author; another reads `.cm/ai.log`) | GitHub App (free tier has a monthly PR cap). GitHub Server, GitLab and Bitbucket connect through the LinearB app | Public repo `linear-b/gitstream`; license not stated | [docs.gitstream.cm](https://docs.gitstream.cm/), AI labels (search) |
| Sleuth Skills | Manages and distributes rules, MCP servers, skills, prompts and hooks across Claude Code, Codex, Cursor, Copilot and others. Sleuth DORA is still a separate product | A CLI on each machine syncs the files to each AI client; can sync to GitHub | Not stated | [sleuth.io](https://www.sleuth.io/) |
| AGENTS.md | One shared instruction file read by many agents. Stewarded by the Agentic AI Foundation (Linux Foundation). The nearest file wins | Plain Markdown in the repo | Open format | [agents.md](https://agents.md/) |
| Claude Code and AGENTS.md | Claude Code (v2.1.277 or later) reads `AGENTS.md` when there is no `CLAUDE.md`. If both exist, it reads only `CLAUDE.md` unless `CLAUDE.md` imports `@AGENTS.md`. The docs say CLAUDE.md is context, not enforcement; use a PreToolUse hook to block an action | Not applicable | Not applicable | [code.claude.com/docs/en/memory](https://code.claude.com/docs/en/memory) |

## 3. Compliance evidence that reads GitHub or Azure DevOps

| Product | What it checks | How it connects | Open source | Link |
|---|---|---|---|---|
| Vanta | GitHub repos, PRs, settings, vulnerabilities, issues and user access. 25+ tests, among them "application changes reviewed" and "branch protection enforced for admins". 35+ frameworks | GitHub App, read-only by default (write is optional, for task tracking); needs an org Owner to connect. No Azure DevOps page found | No | [integration](https://www.vanta.com/integrations/github), (search) [guide](https://help.vanta.com/en/articles/14845240-github-integration-guide) |
| Drata | "Test 8 Formal Code Review Process" reads branch settings. On GitHub, a protection rule on the default branch must require a PR. On Azure DevOps, at least one reviewer with self-approval off, or two reviewers. The page names no SOC 2 or ISO control | GitHub App with read scopes (search). Azure Repos uses OAuth with read access to the org and projects | No | [Test 8](https://help.drata.com/en/articles/4776886-test-8-formal-code-review-process), [Azure Repos](https://help.drata.com/en/articles/5495253-azure-repos-devops-integration-guide) |
| Secureframe | Five Azure DevOps checks: 1 independent approval required on production branches, 1 independent approval on each PR, and SAST, integration tests and dependency checks before merge. Needs PR flow and a build validation policy | OAuth: its own app, or your app registration. Read scopes `vso.code`, `vso.project`, `vso.graph`, `vso.profile` | No | [support article](https://support.secureframe.com/en/articles/15111731-azure-devops) |

**Pattern.** All three check settings (is protection on?) and sample PRs (was this PR approved?). None of the pages fetched say they read a gate verdict, a decision register or tag immutability. That is the gap a govkit evidence pack could fill as a file these tools can attach.

## 4. Delivery metrics (DORA)

| Product | What it does | How it collects | Open source | Link |
|---|---|---|---|---|
| LinearB | All four DORA metrics, PR size, benchmarks, "Govern AI code", AI code reviews | GitHub, GitLab, Bitbucket, Azure DevOps, Jira; AI tools (Copilot, Cursor, Claude and others); API and MCP server. Mechanism not stated | gitStream repo public; rest no | [dora-metrics](https://linearb.io/platform/dora-metrics) |
| Swarmia | DORA, AI adoption and cost, surveys, investment balance; MCP server | Swarmia GitHub App (or your own App); does not store source code | No; free sign-up | [swarmia.com](https://www.swarmia.com/), [GitHub help](https://help.swarmia.com/getting-started/integrations/github) |
| DX (Atlassian) | DX Core 4, AI Measurement ("AI-generated code by commit, PR, team, agent, repo") | Connectors and surveys; details not stated. Atlassian bought DX (closed October 2025) | No | [getdx.com](https://getdx.com/), [Atlassian](https://www.atlassian.com/blog/announcements/atlassian-acquires-dx) |
| Jellyfish | AI Impact: adoption, spend, and outcomes. DORA not named | "Derives AI signals from Git, planning and workflow data"; Git hosts including Azure Repos; AI tools including Claude | No | [ai-impact](https://jellyfish.co/platform/ai-impact/) |
| Sleuth DORA | DORA tracking; still listed, but the site now leads with Skills | Not stated | No | [sleuth.io](https://www.sleuth.io/) |
| Apache DevLake | DORA dashboards over Jira, GitHub, GitLab, Jenkins, GitHub Actions and others | Plugins with scheduled sync; mechanism not stated on the page | Yes (ASF, incubating) | [devlake.apache.org](https://devlake.apache.org/) |

## 5. Products that combine several of these

- **LinearB**: DORA, AI labels and rules (gitStream), and AI review in one product.
- **Faros AI**: links AI spend to output; "enforce model, budget, and data policy across every agent"; 100+ connectors; Faros Desktop runs on each machine. DORA and open-source status were not stated on the page, and the Community Edition repo returned 404. ([faros.ai](https://www.faros.ai/))
- **Git AI Teams**: attribution, % AI by PR, and links from incidents to AI sessions.
- **Security aggregation**: DefectDojo (BSD-3) imports results from many scanners and has a REST API. Its README does not list which scanner formats it reads (for example SonarQube, Snyk, SBOM). ([repo](https://github.com/DefectDojo/django-DefectDojo))

## What govkit should copy

1. **Agent hooks, not guessing.** Git AI records only what the agent reports through PreToolUse and PostToolUse hooks. govkit already writes Claude Code session rules. A hook-based record fits that approach better than heuristics.
2. **Notes outside the commit message.** A separate notes ref (`refs/notes/ai`) leaves commits untouched and allows one record per commit. If govkit records AI authorship, it should read and write Git AI's v3 format rather than invent its own. Its key prefixes and JSON metadata are simple to parse with Node built-ins.
3. **A cheap first signal: commit trailers.** Claude Code adds a `Co-Authored-By: Claude` trailer, and gitStream already labels PRs from that co-author line. govkit can treat the trailer as "AI touched this commit" with zero install, and treat Git AI notes, when present, as the line-level detail.
4. **Rules that live in the repo and are reviewed like code.** gitStream's YAML rules in the repo match govkit's style (govkit.json and the gates). "Stricter review for AI-written changes in sensitive paths" can be a doc-sync-style map: a path pattern plus an AI marker means an extra required reviewer or a gate fails.
5. **One instruction file.** Ship `AGENTS.md` as the shared rules file and have `CLAUDE.md` import `@AGENTS.md`. Claude Code reads only `CLAUDE.md` when both exist, so the import is required.
6. **Name the control each check meets.** Secureframe lists its five PR checks in plain words. govkit's evidence pack should list, per check, what it proves and which SOC 2 or ISO 27001 control it supports.

## What govkit should leave to others, or integrate with

- **Line-level attribution engine.** Leave it to Git AI. It handles every rewrite case (rebase, squash, stash, amend) in Rust, across about 10 agents. govkit should detect `refs/notes/ai`, read it in the evidence pack and the weekly report, and warn when a server-side squash merge drops the notes.
- **Continuous compliance monitoring.** Leave it to Vanta, Drata and Secureframe. They use GitHub Apps or OAuth with read scopes and cover 35+ frameworks. govkit should produce a per-release evidence file (PR, reviewers, checks, gate verdict, decision links, tag) that an auditor or those tools can take as an upload.
- **DORA dashboards and benchmarks.** Leave them to LinearB, Swarmia, DX, Jellyfish or DevLake. govkit can compute the two numbers it already has data for, deploy frequency from release tags and lead time from PR to tag, in the weekly report, and stop there.
- **Security results.** Leave aggregation to DefectDojo, GitHub code scanning, or the scanners' own dashboards. govkit's gate can record that a scan ran and what its verdict was, with a link, not the findings.
- **Agent asset sync across tools.** This is Sleuth Skills' product. govkit should not build a cross-client sync.

## Where govkit is clearly different

- **It sets up the controls; the others watch them.** The compliance tools check whether branch protection is on. govkit writes the branch flow, the gate and the doc-sync rule into the repo. Their monitors would then pass.
- **It runs locally and needs no GitHub App or OAuth grant.** Every SaaS product above needs an org-level App or OAuth grant. govkit needs only `git` and Node, and posts evidence on the PR itself. This matters for teams that cannot approve a third-party App.
- **Its evidence covers what the others do not read.** None of the pages fetched read a local release-gate verdict, a doc-sync result, a decision register, or immutable tags.
- **It sets rules for the agent's session**: what it may run, trust checks for steps the repo supplies, and a close checklist. Git AI records what the agent wrote, and Sleuth distributes rules. Neither page describes rules about what the agent may run or how a session must close.
- **It is free and open source end to end.** In Git AI, LinearB and Sleuth, the parts covering teams and governance are paid.

## Notes on personal-access-token hygiene

None of the products fetched cover developer PAT hygiene. The compliance tools avoid PATs: Vanta uses a GitHub App, and Drata and Secureframe use OAuth on Azure DevOps. Secureframe also lets you use your own app registration. govkit's story should recommend fine-grained tokens with an expiry date, or a GitHub App, for any token its scripts use. It should not assume a SaaS tool will catch this.
