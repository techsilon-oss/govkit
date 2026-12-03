# Module: evidence-pack

The short version is this module's note in [`module.json`](../../module.json), which `/govkit-init` shows before you say yes. This guide has the detail. The design is in [docs/design/audit-evidence-pack.md](../design/audit-evidence-pack.md).

## What you get
For each release, two files with the same name: `evidence/v1.4.0.json`, the record, and `evidence/v1.4.0.md`, made from it for people. They answer an auditor's change-management questions:

- **What changed:** each change in the release and its pull request, with author, who merged it and when.
- **Who approved it:** each approval, whether the approver was someone other than the author, and whether they approved the last commit.
- **Which checks ran:** every check at the merged commit, and which ones the branch requires.
- **The doc-sync gate's result**, and the **local release gate's** verdict when CI couldn't run (read from its PR comment).
- **Linked work items:** the issues each PR closes or names.
- **AI-assisted commits:** from the `Co-authored-by` trailer, or from Git AI notes when the repo has them ([agents module](agents.md#git-ai-notes)).
- **Commits that came through no pull request.**
- **Whether a release can be changed afterwards** (0.24.0): the rules that stop `v*` tags being moved or deleted.
- **How the release branch is protected** (0.24.0): whether it needs a pull request, how many approvals, which checks, whether force pushes and deletion are blocked, and whether admins are included. Some details need admin access to read; without it they show as unknown, never as off.
- **Sensitive-path review** (0.24.0): with `scripts/sensitive-paths.json` at the tag ([agents module](agents.md)), each rule that applied to a pull request, who it needed and who approved.
- **Decisions** (0.24.0): the `DEC-###` entries added or changed in `docs/PROJECT-HUB.md` between the two tags, and, with the tracker module on, the `needs-decision` issues closed in that time.
- **govkit's checks on the released code** (0.24.0): the doctor of that release, run on a temporary copy of the tag. Which guardrails were on, skipped or missing, the agents' instruction file and declared limits, and where personal tokens were used.

**Exceptions come first**, one line each, in plain words: a merge with no approval from someone other than the author, an approval of an earlier commit, a required check that wasn't green, a failed doc-sync gate, a change with no CI result and no GREEN gate comment, a commit with no PR, release tags that can be moved, a release branch with no protection or no pull-request rule, a sensitive path changed without the approval its rule needs, a guardrail missing at the tag, a personal token in use. Anything govkit couldn't read is an exception too, never a pass.

Each item names the **controls it may support**. govkit's default mapping, `scripts/evidence-controls.json`, cites NIST CSF 2.0, the FFIEC IT Handbook and NCUA 12 CFR Part 748, by ID or section number, with govkit's own one-line topic. The pack says "may support", never "complies": whether a control is met is the auditor's decision.

Part of [#67](https://github.com/techsilon-oss/govkit/issues/67).

## What it changes outside your repo
Nothing. It reads your host with your own access, and writes files in the `evidence/` folder, which git ignores. It never posts, comments or changes a setting. Keeping a pack is your choice: hand it to the auditor, or upload it to your compliance tool.

## Cost
A few API reads per change in the release. Locally they use your `gh` login; in CI, the workflow's `GITHUB_TOKEN`.

## Set up
Run `/govkit-init evidence-pack`. It writes `scripts/govkit-evidence.mjs` and `scripts/evidence-controls.json` (with `scripts/govkit-ai.mjs` and the adapters if they aren't there), adds the `govkit:evidence` npm script and the `evidence/` line in `.gitignore`, and sets `guardrails.evidence-pack.enabled` to `true`.

```bash
npm run govkit:evidence                              # the latest v* tag
npm run govkit:evidence -- --release v1.4.0
npm run govkit:evidence -- --release v1.4.0 --check  # print the exceptions; exit 1 if any
npm run govkit:evidence -- --release v1.4.0 --no-doctor   # leave out govkit's checks at the tag
```

In CI, set `GITHUB_TOKEN` and `GITHUB_REPOSITORY` (Actions sets the second for you). The token needs read access to the repo's contents, pull requests and checks.

### Which controls, and why only these
govkit ships citations only from sources it may redistribute (decision D-011):

| Framework | Cited as | Checked against |
|---|---|---|
| NIST CSF 2.0 (CSWP 29, Feb. 2024) | Subcategory IDs, such as `ID.RA-07` | The NIST publication |
| FFIEC IT Handbook: *Development, Acquisition, and Maintenance* (Aug. 2024) and *Information Security* (Sep. 2016) | Booklet and section, such as `§ VII.B` | The section numbers on the FFIEC InfoBase. The booklet dates come from member-agency notices |
| NCUA 12 CFR Part 748 | Section or appendix paragraph, such as `App. A § III.C.1.e` | The eCFR text |

SOC 2, ISO/IEC 27001 and PCI DSS aren't in the default. Their publishers' terms limit copying, and whether a list of their IDs is allowed is a legal question that is still open. The CRI Profile isn't either, because its licence (CC BY-NC-ND 4.0) bars commercial use and changes. A team with a licence, or with its auditor's mapping, writes its own file in the same shape and sets `guardrails.evidence-pack.controls` to it.

Each row says how its ID was checked, and its strength: `supports`, or `weak` where the link is indirect. Ask your auditor about the weak ones.

### What a pack can't show
Every pack lists these in its own words:
- **Tag and branch protection, and the required checks, are today's settings**, not the settings at each merge. The host keeps no history of them that govkit can read.
- **On a private repo**, whether GitHub enforces branch protection depends on your plan, which the pack can't read.
- **govkit's checks on the released code** need that release's doctor to report as JSON, which it does from govkit 0.24.0. A tag made with older govkit files shows them as couldn't read.
- **Sensitive-path results** apply the rules as they were at the tag to the reviews as they are now.
- **The doc-sync override** (`COMPLIANCE_DOC_REVIEWED=true`) leaves no record.
- **A removed AI trailer** can't be seen.
- **A two-branch flow** (`dev` → `main`): the pack lists the pull requests that merged into the release branch, which are the release PRs. The feature PRs into the working branch aren't listed yet.

## Fix a finding

### "evidence-pack — not decided (opt-in)"
Nothing is wrong. Run `/govkit-init evidence-pack` to choose, or set `enabled: false` with a `skippedReason`.

### "missing scripts/govkit-evidence.mjs" (or the mapping, `govkit-ai.mjs` or the adapters)
Run `/govkit-init --upgrade`: it offers each missing file. The script imports the adapters and `govkit-ai.mjs`, so all three come from the same release.

### "missing package.json script govkit:evidence"
Add `"govkit:evidence": "node scripts/govkit-evidence.mjs"` to `package.json` `scripts`.

### "can't read GitHub"
Locally, run `gh auth login`. In CI, set `GITHUB_TOKEN` and `GITHUB_REPOSITORY`. Reading tag rulesets needs read access to the repo's administration settings in a fine-grained token; the classic protection details need admin access.

### "Couldn't read govkit's checks on the released code: … older than govkit 0.24.0"
The tag was made before the doctor could report as JSON. Releases made after `/govkit-init --upgrade` to 0.24.0 or later have it. To leave the item out, use `--no-doctor`.

### "Release tags can be moved or deleted"
Add a tag ruleset on the host for `refs/tags/v*` that blocks updates and deletion. On GitHub: Settings → Rules → Rulesets → New tag ruleset.

### An exception in a pack
The pack reports; it doesn't judge. An exception is something to explain to the auditor, or a process to fix. `Couldn't read …` means a read failed, often a rate limit: make the pack again.

## Undo
Set `guardrails.evidence-pack.enabled` to `false` with a `skippedReason` in `govkit.json`. Delete `scripts/govkit-evidence.mjs` and `scripts/evidence-controls.json`, and remove the `govkit:evidence` npm script. Keep `scripts/govkit-ai.mjs` if the agents module is on. Packs you made stay in `evidence/` until you delete them.
