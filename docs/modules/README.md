# Modules

One guide for each module. Each guide says what the module does, how to set it up, how to fix what `/govkit-doctor` reports, and how to undo it. The README's [What it scaffolds](../../README.md#what-it-scaffolds) table shows the default for each module.

## On by default

- [trackers](trackers.md): the `CLAUDE.md` block with the branch flow, the working standard, the project hub and the roadmap.
- [release-gate](release-gate.md): your CI checks, run on your machine when GitHub Actions can't run.
- [ci](ci.md): a check that your repository has a CI workflow with the same checks as the release gate.
- [pre-push-hook](pre-push-hook.md): a git hook that stops a push straight to the release branch.
- [doc-sync](doc-sync.md): a pull request check that changed code came with its mapped doc.
- [docs-sync-check](docs-sync-check.md): the facts from git and GitHub at the start of a session, and a warning for a stale doc.
- [versioning](versioning.md): the version bump, the release tag and the release status.
- [supabase-account](supabase-account.md): the Supabase CLI, run with this repository's own token.

## Opt-in

- [tracker](tracker.md): work items as GitHub issues, the decision register and the status report.
- [agents](agents.md): rules for AI agents that the doctor checks, and the review for sensitive paths.
- [evidence-pack](evidence-pack.md): an evidence pack for an auditor, for each release.

## Detected

- [docs-kit](docs-kit.md): what govkit reports when the repository uses docs-kit.
- [security-kit](security-kit.md): what govkit reports when the repository uses security-kit, and the list of companion kits.
