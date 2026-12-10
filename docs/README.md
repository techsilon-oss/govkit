# govkit docs

Where to find things. Each subject folder has a `README.md` that maps it. To learn what govkit does and how to start, read the [README](../README.md) first.

## Subjects

- [modules](modules/README.md): one guide for each module: what it does, how to set it up, how to fix what the doctor reports, and how to undo it.
- [design](design/README.md): design notes for larger features, with the questions decided along the way.
- [research](research/README.md): comparisons with other products, made before a feature was planned.
- [archive](archive/README.md): old build notes, kept for history. They are not current.

## At the docs root

- [FAQ.md](FAQ.md): short answers that link to the guides.
- [UPGRADING.md](UPGRADING.md): renames and breaking changes, one section per release.
- [EXTENDING.md](EXTENDING.md): add your repository's own steps to `/govkit-session`.

## govkit's own project files

These two files are govkit's own project memory, not documentation for users.

- [PROJECT-HUB.md](PROJECT-HUB.md): status, decisions and session handoffs.
- [LESSONS.md](LESSONS.md): lessons learned, so a mistake is not made twice.

This folder follows the [docs-kit](https://github.com/techsilon-oss/docs-kit) layout. `npm run docs:check` checks it, and CI runs the check on every pull request.
