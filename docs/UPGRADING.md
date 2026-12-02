# Upgrading govkit

Most releases need only `/govkit-init --upgrade` (see the README's [Upgrading](../README.md#upgrading)). A release that renames or removes something gets a section here with the exact steps. [CHANGELOG.md](../CHANGELOG.md) lists every release.

## 0.15 → 0.16

0.16.0 removes the old names that 0.8.0 kept as aliases (#29). A repo that still uses one gets a clear failure, not a silent change.

| Removed | Use instead |
|---|---|
| `/sdlc` | `/govkit-session` |
| `/sdlc-docs` | `/govkit-docsync` |
| npm scripts `sdlc-docs:audit`, `:gate`, `:report` | `docsync:audit`, `:gate`, `:report` |

If your repo has **its own** `/sdlc` or `/sdlc-docs` skill (`.claude/skills/sdlc/`), it is not affected: that skill is yours.

### Steps, in each repo
1. Update the plugin, then restart Claude Code.
2. Commit or stash your work.
3. Run `/govkit-init --upgrade`.
4. Say yes to `package.json#scripts`, if it is listed. It removes each `sdlc-docs:*` script whose value is still exactly `npm run docsync:<name>`, the alias 0.8.0 wrote.
5. Read the lines that start with ℹ️. Each is an old script that you changed. The upgrade keeps it. Rename or remove it yourself.
6. Run `/govkit-doctor`. Fix each line marked ❌: a workflow, a git hook or a script that still runs an old name. `--ci` fails on those lines.
7. Commit: `chore(govkit): upgrade to 0.16.0`.

### A repo still on 0.7 or older
The upgrade still carries the whole 0.8.0 rename: it moves `scripts/sdlc-docs.mjs` and `sdlc-docs.yml` to their new names, and renames the npm scripts in place. No alias is left behind. Follow [0.7 → 0.8](#07--08) for the rest.

### Common problems
- **The doctor's `--ci` fails after the upgrade.** A workflow, a git hook or a `package.json` script still runs an old name. The doctor prints the file and line. Change it to the new name.
- **`/sdlc` says "unknown skill".** Use `/govkit-session`. Update any doc that tells people to run `/sdlc`.
- **A mention in a doc.** It is a warning only. Fix it, or add it to `oldNames.ignore` in `govkit.json`.

## 0.9 → 0.10

Nothing is renamed. One requirement can break a CI setup:

- **The doc-sync workflow now runs `actions/checkout@v7` and `actions/setup-node@v7`, on Node 24. A self-hosted Actions runner must be v2.327.1 or later.** GitHub-hosted runners already are. Check before upgrading: the runner's version is in Settings → Actions → Runners, or in its `_diag` logs. Self-hosted runners update themselves unless registered with `--disableupdate`.

Then, as usual:
1. Update the plugin, commit or stash your work, and run `/govkit-init --upgrade`. It offers `scripts/govkit-doctor.mjs` (findings now link to their fix) and `.github/workflows/govkit-docsync.yml` (the new action versions; no failed comment on fork PRs). The workflow's check name is unchanged, so a branch rule requiring "Doc-sync (gate)" keeps working.
2. Commit: `chore(govkit): upgrade to 0.10.0`.

## 0.7 → 0.8

0.8.0 renames govkit's skills so they can't clash with a project's own skills of the same name, and moves the files and npm scripts that went with them. **The old names worked as aliases until 0.16.0, which removed them: see [0.15 → 0.16](#015--016).**

| Old | New |
|---|---|
| `/sdlc` | `/govkit-session` (`status`, `close`, or a task) |
| `/sdlc-docs` | `/govkit-docsync` |
| `scripts/sdlc-docs.mjs` | `scripts/govkit-docsync.mjs` |
| `.github/workflows/sdlc-docs.yml` | `.github/workflows/govkit-docsync.yml` (the **check name**, "Doc-sync (gate)" / "Doc-sync (warn)", **is unchanged**: a branch protection rule requiring it keeps working) |
| npm scripts `sdlc-docs:audit`, `:gate`, `:report` | `docsync:audit`, `:gate`, `:report` (0.8.0 to 0.15.x kept the old keys as aliases; 0.16.0 renames them in place) |

### Steps, in each repo

1. **Update the plugin:** `claude plugin marketplace update govkit-marketplace`, then `claude plugin update govkit` (or `/plugin` → govkit → Update). Restart Claude Code.
2. **Commit or stash your work.** The upgrade runs only on a clean working tree, so it lands as one change you can review and revert.
3. **Run `/govkit-init --upgrade`.** For each item it shows a diff and asks:
   - `scripts/sdlc-docs.mjs` and the workflow move to their new names, and the old files are deleted. **If you edited one of them, it is not moved or deleted:** the upgrade says so and saves the diff to `.git/govkit/upgrade-<name>.diff`, so you can carry your change over and then delete the old file yourself.
   - **`package.json` is the one file govkit edits that it does not own.** Only scripts whose value runs `scripts/sdlc-docs.mjs` change: the path is rewritten, and the three scripts init wrote are renamed to `docsync:*`, with each old key kept as `npm run docsync:<name>`. Nothing else in the file changes. If it can't edit the file line by line (for example, it's minified), the upgrade stops and tells you which scripts to change by hand.
   - `govkit.json` follows: the doc-sync guardrail's `expects` and `expectsScripts` take the new names.
   - **`bootstrapDocs`**: if yours is still the old default (`PROJECT-HUB`, `PRIORITY-ROADMAP`, `CLAUDE.md`), it offers the new one without `CLAUDE.md`, which holds rules, not status. If you changed the list, it's left as it is.
   - `govkit-doctor.mjs`, `docs-sync-check.mjs` and `.githooks/pre-push` update as usual (the hook now suggests a PR from the branch you pushed, not from `dev`).
4. **Run `/govkit-doctor`.** It lists every remaining reference to an old name in `CLAUDE.md`, `docs/`, `.github/` and your git hooks, with file and line. Fix them, in particular any CI step that runs `npm run sdlc-docs:*`, before the aliases are removed.
   - If your repo has **its own** `/sdlc` or `/sdlc-docs` skill (`.claude/skills/sdlc/`), mentions of that name are yours and are not listed.
   - To keep a reference on purpose, add it to `govkit.json`: `"oldNames": { "ignore": ["docs/history/**", "CLAUDE.md:42"] }`.
5. **Add a `last checked YYYY-MM-DD` line** near the top of `docs/PROJECT-HUB.md` and `docs/PRIORITY-ROADMAP.md`, if they don't have one. The trackers are yours, so the upgrade doesn't touch them. New repos get the line from init. Without it, `docs-sync-check` reports "declares no date".
6. **The `CLAUDE.md` govkit block** now says `/govkit-session`. If you never edited your block, it matches an older release's and the upgrade offers the new one, default yes. If you edited it, it shows the diff and defaults to no, because the block is yours: take the new lines (the diff is saved), or change `/sdlc` by hand.
7. Review `git diff` and commit: `chore(govkit): upgrade to 0.8.0`.

0.16.0 removed the aliases. See [0.15 → 0.16](#015--016).
