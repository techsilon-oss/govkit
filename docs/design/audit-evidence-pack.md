# Design note: audit evidence pack (#67)

Status: decided (D-007 to D-011 in #38). Part 1 shipped in 0.23.0: E1, E4 to E10, E12, exceptions, JSON and Markdown, and the control mapping. Part 2 in 0.24.0: E2, E3, E11, E13, E14, E15 and the doctor's `--json`. Next: period packs (#78), then E16 with the security kit (#71). Written 2026-12-02 against govkit 0.14.0 (pinned).

**Changed by D-011:** the shipped mapping cites NIST CSF 2.0, the FFIEC IT Handbook and NCUA 12 CFR 748, not the SOC 2 and ISO table below. SOC 2, ISO/IEC 27001 and PCI DSS wait for a lawyer's answer on their terms; the CRI Profile is not shipped. The table below stays as the research record.
Inputs: #67 and its research comment, #66 (see `design-66-ai-agent-governance.md`), #65, #71, `docs/research/products-2026-12.md`, DEC-002 to DEC-008, `scripts/release-gate.ts`, `scripts/govkit-docsync.mjs`, `scripts/govkit-adapters.mjs`.

## Goal

For each release, or for a period such as a quarter, the team gets one file pair that answers an auditor's change-management questions:

- What changed in this release, and through which PRs?
- Who approved each change, and was that person someone other than the author?
- Which checks ran, and what was their result at merge: CI, the doc-sync gate, the local release gate when CI was down?
- Which changes did an AI agent help write, and did a named reviewer check the sensitive ones (#66)?
- Which decisions were recorded, and is the release tag protected from being moved?
- **What went wrong:** every exception, in plain words, at the top.

The team hands the pack to an auditor, or uploads it to a compliance tool as evidence. govkit needs no GitHub App and no OAuth grant: it uses the access the team already has (`gh` locally, `GITHUB_TOKEN` in CI).

## What govkit does, and what it leaves to others

| govkit does | govkit leaves to others |
|---|---|
| A pack per release (and per period) from data it can read: git, tags, PRs, reviews, checks, its own gates, the hub and register | Continuous monitoring and alerts (Vanta, Drata, Secureframe) |
| States which control each item supports, in plain words | Deciding whether a control is met. The auditor decides; the pack says "supports", never "complies" |
| Lists exceptions; never hides or excuses them | Fixing the process that caused them |
| Reads the release gate's result | Changing the gate: release-gate-kit owns it (CLAUDE.md rule) |
| Reads a security kit's result when one is set up (#71) | Scanner results, SBOMs: the security kit, connected the docs-kit way |
| Reads AI markers and Git AI notes (#66) | Writing AI line records (Git AI) |

The pack does not monitor. It is produced when someone asks, and it records the state at that moment.

## Design

### Contents of a release pack

Range: from the previous `v*` tag (exclusive) to this tag (inclusive), on the release branch.

| # | Item | Source |
|---|---|---|
| E1 | Release identity: version, tag, commit SHA, tag date, previous tag | git |
| E2 | Tag protection: is a rule in place that stops `v*` tags being moved or deleted | host adapter |
| E3 | Branch protection on the release branch, at the time of the pack: PR required, approvals required, required checks, admins included | host adapter |
| E4 | Every change in the range: the PR (number, title, author, merged by, merged at, merge method) | host adapter |
| E5 | Approvals per PR: reviewer, state, on which commit; "independent" when the reviewer is not the author and approved the last commit | host adapter |
| E6 | Checks per PR at the merged head: name, conclusion, required or not | host adapter |
| E7 | Doc-sync result per PR: the `Doc-sync (gate\|warn)` check conclusion | host adapter |
| E8 | Local release gate, when used: verdict, commit, time, mode, from the evidence comment on the PR | host adapter (PR comments) |
| E9 | Linked work items per PR: issues closed or named | host / tracker adapter |
| E10 | AI marker per commit and per PR: signal, and line counts when Git AI notes exist (#66 part 2) | git |
| E11 | Sensitive-path rule results per PR (#66 part 3) | host adapter |
| E12 | Commits on the release branch that came through no PR | git + host adapter |
| E13 | Decisions: `DEC-###` entries added or changed in `docs/PROJECT-HUB.md` in the range; register items (`D-###`) closed in the range | git; tracker adapter |
| E14 | Guardrail state at the tag: the doctor's result, run against the tagged tree | `govkit-doctor.mjs --json` (new flag) |
| E15 | Agent rules and token findings at the tag (#66 parts 1, 4, 5) | doctor |
| E16 | Security results, only when a security kit is set up: its `check --json` result, linked, not copied (#65, #71) | the kit |

A **period pack** lists the release packs whose tag date is in the period, adds the commits on the release branch in the period that are in no release yet, and repeats every exception at the top. It reads the release packs; it does not compute anything again.

### Exceptions

Exceptions come first in the Markdown, one line each, in plain words, with a link. The pack lists every one it finds and does not judge it. Kinds:

| Kind | Plain words in the pack |
|---|---|
| `no-pr` | "Commit abc1234 reached main without a pull request." |
| `no-independent-approval` | "PR 120 was merged with no approval from someone other than its author." |
| `approval-before-last-commit` | "PR 120 was approved, then changed; the last commit had no approval." |
| `required-check-not-green` | "PR 121 was merged while the required check 'Validate and test' was failing." |
| `doc-sync-gate-failed` | "PR 122 was merged while the doc-sync gate failed." |
| `gate-red-or-missing` | "PR 123 was merged while CI could not run, and has no GREEN release-gate comment." |
| `sensitive-path-unreviewed` | "PR 124 changed src/billing/ with AI help and had no approval from org/payments-owners." |
| `ai-notes-lost` | "PR 125 had AI line records that the merge did not keep." |
| `tag-not-protected` | "Release tags can be moved or deleted." |
| `protection-not-enforced` | "The host does not enforce branch protection on this repo's plan; the pre-push hook is the only block." |
| `unknown` | "Reviews for PR 126 could not be read (rate limit)." Anything the pack could not read is an exception, never a pass |

Limits that the pack always states, in its header:

- E3 is the setting **at the time of the pack**, not at each merge. The host keeps no history of these settings that govkit can read.
- The doc-sync override `COMPLIANCE_DOC_REVIEWED=true` is an environment variable and leaves no record. The pack cannot show its use. (A fix belongs in a later change to the doc-sync runner: print the override in its output, so the PR comment records it.)
- The AI marker depends on the trailer or on Git AI notes. A removed trailer is not visible.

### File format

Two files per pack, with the same base name. The JSON is the record; the Markdown is made from the JSON and is for people.

- `v1.4.0.json`, `v1.4.0.md` for a release; `2026-Q4.json`, `2026-Q4.md` for a period.
- The JSON is stable: keys are added, never renamed, inside one `schema` major version.
- The JSON carries its own sha256 in the Markdown footer, so a reader can check the pair belongs together.

JSON shape (sketch; values are examples):

```json
{
  "schema": "govkit-evidence/1",
  "kind": "release",
  "repo": "owner/name",
  "host": "github",
  "tracker": "github",
  "generated": { "at": "2026-12-02T10:00:00Z", "by": "govkit 0.15.0", "who": "git config user.name" },
  "release": { "version": "1.4.0", "tag": "v1.4.0", "sha": "…", "taggedAt": "…", "previousTag": "v1.3.2", "branch": "main" },
  "settings": {
    "tagProtection": { "state": "on", "rule": "Protect release tags" },
    "branchProtection": { "state": "on", "readAt": "2026-12-02T10:00:00Z", "prRequired": true, "approvals": 1, "requiredChecks": ["Validate and test"], "adminsIncluded": true, "enforced": true }
  },
  "changes": [
    {
      "pr": 124, "title": "…", "url": "…", "author": "a", "mergedBy": "b", "mergedAt": "…", "mergeMethod": "squash",
      "commits": [ { "sha": "…", "ai": { "marked": true, "signal": "trailer", "lines": null } } ],
      "approvals": [ { "by": "c", "state": "APPROVED", "commit": "…", "independent": true, "onLastCommit": true } ],
      "checks": [ { "name": "Validate and test", "conclusion": "success", "required": true } ],
      "docSync": { "mode": "gate", "conclusion": "success" },
      "releaseGate": null,
      "sensitivePaths": [ { "rule": "payments", "when": "ai", "result": "fail", "required": ["org/payments-owners"], "approvedBy": [] } ],
      "workItems": [ { "id": 98, "url": "…", "closed": true } ]
    }
  ],
  "directCommits": [],
  "decisions": [ { "id": "DEC-009", "title": "…", "commit": "…" } ],
  "register": [ { "id": "D-003", "closedAt": "…" } ],
  "guardrails": { "doctor": { "ok": [], "skipped": [], "missing": [] } },
  "agents": { "instructionFile": { "path": "AGENTS.md", "sha256": "…", "imported": true }, "tokens": [] },
  "kits": { "security": null },
  "exceptions": [ { "kind": "sensitive-path-unreviewed", "pr": 124, "text": "PR 124 changed src/billing/ with AI help and had no approval from org/payments-owners." } ],
  "unknown": [],
  "controls": [ { "item": "E5", "framework": "SOC 2 TSC 2017 (rev. 2022)", "id": "CC8.1", "verified": "secondary source" } ]
}
```

`unknown` lists what could not be read. An adapter operation that answers `unsupported` (DEC-008) goes here with its reason, never into a pass.

### Where it is written

By default, to `evidence/` at the repo root, which `/govkit-init` adds to `.gitignore` next to `test-results/`. The pack is a file on the user's machine until they choose what to do with it. Options for keeping it are open question 1.

### How it is produced

One new owned script, `scripts/govkit-evidence.mjs`, dependency-free, importing `govkit-adapters.mjs` and `govkit-ai.mjs` (#66):

```
npm run govkit:evidence -- --release v1.4.0      # one release
npm run govkit:evidence -- --since 2026-10-01 --until 2026-12-31 --name 2026-Q4   # a period
npm run govkit:evidence -- --release v1.4.0 --check   # print the exceptions only; exit 1 if any
```

It runs locally (with `gh`) or in CI (with `GITHUB_TOKEN`), through the same adapter in both. It writes files and reads the host; it never posts, comments or changes a setting. `/govkit-session close` offers it after a release is tagged: "Write the evidence pack for v1.4.0?" Never without a yes.

New host-adapter operations (GitHub first; others answer `unsupported`):

| Operation | Returns | Used for |
|---|---|---|
| `tags()` | tags with SHA and date | E1 |
| `tagRules()` | the rules that apply to `refs/tags/v*` | E2 |
| `branchRules(branch)` | the protection that applies to the branch, and whether the plan enforces it | E3 |
| `prsForCommits(shas)` | the PR that brought each commit in, or none | E4, E12 |
| `prReviews(number)` | reviews with author, state, commit | E5, E11 |
| `prChecks(sha)` | check runs with conclusion; which are required | E6, E7 |
| `prComments(number)` | comments | E8 |
| `prCommits(number)` | the PR's own commits | E10 (lost notes) |
| `prFiles(number)` | changed paths | E11 |

Tracker-adapter operations: `linkedItems(pr)` (E9) and `closedRegisterItems(since, until)` (E13). The existing `item(number)` and `comments(number)` read the register.

**The release gate's result (E8).** `release-gate.ts` writes Markdown only. Until release-gate-kit writes a JSON result, the pack reads the PR comment whose heading starts `## 🔐 Local Release Gate —`, and takes the verdict, commit and time from it. A JSON result from the gate is a request to release-gate-kit, made there (CLAUDE.md: the gate is fixed upstream, never here). The pack then prefers the JSON.

**The doctor's result (E14, E15).** `govkit-doctor.mjs` gets a `--json` flag that prints the OK, SKIPPED and MISSING lists. The pack runs it on a temporary `git worktree` of the tag, so the result is the tagged state, not the working tree.

### Mapping to change-management controls

The pack says "this item supports …". It never says a control is met.

Verification, as of 2026-12-02:

- **SOC 2.** The control IDs and their topics were checked against a public mapping made from the AICPA's *2017 Trust Services Criteria (With Revised Points of Focus – 2022)*: [opensecurityarchitecture.org/frameworks/soc2-tsc](https://opensecurityarchitecture.org/frameworks/soc2-tsc). The AICPA's own text needs an AICPA account to download, so the wording was **not** read from the AICPA. Topics below are summaries, not the criteria's text.
- **SOC 2 renumbering.** The AICPA published an exposure draft of revised criteria on 2026-10-27 (comments to 2027-01-15; if final, for engagements from 2027-12-31). It would split CC8.1 into three criteria numbered CC7.1–CC7.3 ([A-LIGN summary](https://www.a-lign.com/articles/proposed-soc-2-trust-services-criteria-updates-what-you-need-to-know); other summaries disagree on the numbers). So every control ID in the JSON carries its framework version, and the mapping is a data file, not code.
- **ISO/IEC 27001:2022 Annex A.** Control numbers and topics were checked against [opensecurityarchitecture.org/frameworks/iso-27001-2022](https://opensecurityarchitecture.org/frameworks/iso-27001-2022), which gives its own short titles, not the standard's. The standard's text is sold by ISO and was not read.

| Item | What it shows | SOC 2 (TSC 2017, rev. 2022) | ISO/IEC 27001:2022 Annex A |
|---|---|---|---|
| E1 Release identity | Which code was released, and when | CC8.1 change management | 8.32 change management |
| E2 Tag protection | A released version cannot be changed afterwards | CC8.1 | 8.32; 8.4 access to source code |
| E3 Branch protection | Changes to the release branch must go through a PR and checks | CC8.1; CC6.1 logical access | 8.32; 8.4 |
| E4 PR per change | Each change was proposed and recorded | CC8.1 | 8.32 |
| E5 Independent approval | Someone other than the author approved the final change | CC8.1; CC6.3 role-based access and separation of duties | 8.32; 8.4 |
| E6 Checks | The change was tested before merge | CC8.1 | 8.29 security testing in development and acceptance; 8.32 |
| E7 Doc-sync | Documentation changed with the code it describes | CC8.1 (documents changes) | 5.37 documented operating procedures; 8.32 |
| E8 Release gate | Tests ran even when CI could not | CC8.1 | 8.29; 8.32 |
| E9 Work items | Each change traces to a request | CC8.1 (authorises changes) | 8.32 |
| E10 AI marker | Which changes an agent helped write | not mapped: no control names AI authorship. Supports E5 and E11 | not mapped. Supports 8.25 secure development life cycle |
| E11 Sensitive paths | Risky areas got the named reviewer | CC8.1; CC6.3 | 8.25; 8.28 secure coding; 8.32 |
| E12 Direct commits | Changes that skipped the process | CC8.1 (exception) | 8.32 (exception) |
| E13 Decisions | Architecture and process decisions are recorded | CC3.4 changes that could affect internal control (**weak match; check with the auditor**) | 8.25 (**weak match**) |
| E14 Guardrail state | The change controls themselves were in place | CC8.1 | 8.9 configuration management; 8.32 |
| E15 Agent rules, tokens | Agent limits declared and set; where personal tokens are used | CC6.1 | 5.17 authentication information; 8.2 privileged access rights; 8.5 secure authentication |
| E16 Security kit | Scans ran on this release | CC7.1 detecting configuration changes and new vulnerabilities | 8.29; 8.8 management of technical vulnerabilities (**8.8 not checked**) |

Not verified: the exact criterion text of every SOC 2 ID above; the standard's titles for every ISO number; ISO 8.8 (not on the checked list). The shipped mapping file marks each row `verified: "secondary source"` or `"not verified"`, and the Markdown prints that mark. A team replaces the file with its auditor's mapping when it has one.

### Settings in govkit.json

```jsonc
"guardrails": {
  "evidence-pack": {
    "enabled": true,
    "dir": "evidence",                    // where the files go
    "controls": "scripts/evidence-controls.json",   // the mapping; govkit ships a default
    "period": null                        // or "quarter": the session offers a period pack at quarter end
  }
}
```

Missing entry = module not set up; `/govkit-doctor` shows it as an undecided opt-in (a notice, never a failure).

## How it is tested

`node --test`, with Node built-ins and `git` only:

- **Range:** a temp repo with three tags; the pack for the middle tag has exactly the commits between the first and second.
- **Adapters faked:** a fake host returns PRs, reviews, checks and comments, as `adapters.test.mjs` does with an injectable `fetchImpl` and `run`. One test per exception kind: the pack lists it with the right text.
- **Unknown:** an operation that answers `unsupported`, a rate-limited answer and a failed page each go to `unknown` and to the exceptions, never to a pass.
- **Release gate comment:** GREEN, RED and no comment, parsed from the exact heading `renderReport()` writes; a test fails if release-gate-kit changes that heading.
- **AI:** trailer and notes cases come from #66's tests.
- **Doctor `--json`:** same lists as the text output, on govkit's own repo.
- **Format:** the Markdown is made from the JSON only (a test renders it from a fixture JSON); the JSON validates against the shape above; the sha256 in the footer matches.
- **Period pack:** two release packs plus unreleased commits; exceptions repeated at the top.
- **Upgrade:** from 0.14.0, `--upgrade` offers `govkit-evidence.mjs` with the adapters and `govkit-ai.mjs`, and refuses one without the others.
- **On itself:** govkit makes the pack for its own latest tag in CI as a smoke test (written, not kept).

## Rollout and upgrade

Nothing changes in a repo until its owner chooses.

- A plugin update changes no file in any repo. The doctor lists `evidence-pack` as an undecided opt-in module: a notice, never a `--ci` failure.
- `/govkit-init` (or running it again) asks once. Yes: it writes `scripts/govkit-evidence.mjs`, the default control mapping, the `govkit:evidence` npm script and the `evidence/` line in `.gitignore`. No: `enabled: false` with the reason.
- `/govkit-init --upgrade` offers the changed adapters and the new doctor flag like any owned file: diff shown, yes required, edited files default to no with the diff saved. The CHANGELOG entry names each owned file (doc-sync gate).
- The module note in `module.json` gives: youGet, changesOutsideRepo ("Nothing: it reads the host and writes local files"), costs ("API reads with your own access; in CI, a few seconds of Actions minutes"), undo, readMore.
- Hosts other than GitHub: each operation answers `unsupported` until #69 builds it, and the pack shows those items as unknown.
- Order: (1) E1, E4–E9, E12, exceptions, JSON and Markdown; (2) E2, E3, E13, E14; (3) E10, E11, E15 with #66; (4) E16 with the security kit; (5) period packs.

## Open questions

1. **Where is a finished pack kept?**
   Options: (a) simplest: a local file in the ignored `evidence/` folder; the team decides what to do with it; (b) attached to the host's release for the tag, so each tag carries its pack; (c) committed to the repo through a PR after each release.
   Recommendation: (a) as the default, with (b) offered on a yes by `/govkit-session close`. (c) adds a PR after every release on trunk repos (DEC-002) and puts audit files in the code history. Confidence: medium.
   Blocks: the close step and the `dir` default. Not the pack itself.

2. **Per release only, or periods too, in the first version?**
   Options: (a) simplest: per release only; (b) both.
   Recommendation: (a). A period pack only reads release packs, so it can follow without changing the format. Auditors usually ask for a period, so (b) is the second step, not a later idea. Confidence: high.
   Blocks: rollout step (5).

3. **Which controls does the shipped mapping name, given the SOC 2 renumbering proposal?**
   Options: (a) simplest: name no IDs; ship the plain-words "what it shows" column only, and let each team add its auditor's mapping; (b) ship SOC 2 TSC 2017 and ISO/IEC 27001:2022 IDs, marked "secondary source", with the framework version on each; (c) (b) plus the draft SOC 2 numbers.
   Recommendation: (b). Both versions are what audits use today; the version label and the data file make a later update a mapping change, not a format change. Do not ship draft numbers. Confidence: medium.
   Blocks: the default `evidence-controls.json` and the control column in the Markdown.

4. **Does the pack wait for release-gate-kit to write a JSON result?**
   Options: (a) simplest: parse the PR comment now; ask release-gate-kit for JSON, switch when it ships; (b) wait for the JSON.
   Recommendation: (a). The comment is the evidence teams post today, and the heading test catches a change. The request to release-gate-kit is a decision for its owner. Confidence: high.
   Blocks: E8 only.
