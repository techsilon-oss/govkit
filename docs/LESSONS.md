# Lessons

Things a session learned the hard way, so the next session does not learn them again. `/govkit-session close` adds an entry when a session hits a correction, a surprise or a workaround. A session with nothing new adds nothing.

Each entry has a number that never changes. To change a rule, add a new entry that names the old one.

## L-001 — A PR body never puts a closing word before an issue number
- **Problem:** a PR body said "closes #14". GitHub closed the issue at the merge, before its `Completed:` comment was written, so the weekly report had no summary for it.
- **Rule:** name issues in a PR body without "close", "fix" or "resolve" before the number. Close each issue by hand, with its `Completed:` comment.
- **Why:** the weekly report reads the `Completed:` line. An issue closed without one shows no deliverable.
- **How to apply:** every PR body, every PR title.
- **Date:** 2026-10-29

## L-002 — Tag a release right after its merge
- **Problem:** the release check failed on the next PR, because `main`'s last release had no tag yet.
- **Rule:** tag `v<version>` on the merge commit, and publish the Release, before opening the next PR.
- **Why:** `npm run release:check -- --pr` fails while `main`'s release is untagged.
- **How to apply:** after every merge that bumps the version.
- **Date:** 2026-11-14

## L-003 — Never rewrite a pushed branch; the maintainer pushes release tags
- **Problem:** in auto mode, a force-push to a feature branch and a release tag push were both blocked.
- **Rule:** add follow-up commits instead of rewriting a pushed branch. PRs are squash-merged, so `main` looks the same. Give the maintainer the exact tag command, or wait for their explicit "tag it".
- **Why:** release tags can never move or be deleted, and a rewritten branch can lose a reviewer's context.
- **How to apply:** any change after a push; every release tag.
- **Date:** 2026-12-02

## L-004 — Edit code that holds backslashes with the Edit tool, not a heredoc
- **Problem:** a Node script passed through a shell heredoc lost the backslashes in regexes and escaped strings, so the replacement text did not match.
- **Rule:** for any text with `\`, `\n`, a regex or a Windows path, use the Edit or Write tool.
- **Why:** the shell changes backslashes before the script sees them.
- **How to apply:** scripted multi-file edits in this repo.
- **Date:** 2026-12-02
