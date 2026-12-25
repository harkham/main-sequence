# Contributing

You need Node 22.18 or later, and [pnpm](https://pnpm.io).

```sh
pnpm install       # also installs the hook that checks commit messages
pnpm dev           # the app, on http://localhost:5173
pnpm check         # lint, types, unit tests: a few seconds
pnpm e2e           # browser tests (once: pnpm exec playwright install)
pnpm size          # after pnpm build: how much code a visitor downloads
```

The interface is tested in Chromium, Firefox and WebKit, the engine of Safari. The
3D is tested in Chromium. For one browser: `pnpm e2e --project=interface-safari`.

## Commit messages

The next version number is computed from the commit messages, so they follow
[Conventional Commits](https://www.conventionalcommits.org):

```
type(scope): what changes, in lower case
```

| Message                                             | After 0.4.2 | After 1.4.2 |
| --------------------------------------------------- | ----------- | ----------- |
| `fix: read releases without a date`                 | 0.4.3       | 1.4.3       |
| `perf(gas): take fewer steps outside the shell`     | 0.4.3       | 1.4.3       |
| `feat(atlas): search for a star`                    | 0.5.0       | 1.5.0       |
| `feat!: change the snapshot format`                 | 0.5.0       | 2.0.0       |
| `docs:` `test:` `refactor:` `build:` `ci:` `chore:` | no release  | no release  |

A line that starts with `BREAKING CHANGE:` at the end of the message does the
same as the exclamation mark. Before 1.0.0, a breaking change only moves the
minor number.

A git hook refuses other messages. On pull requests, CI checks every commit, and
the title too: "Squash and merge" turns it into the commit message.

## How a version comes out

Nobody edits a version number or creates a tag by hand.
[release-please](https://github.com/googleapis/release-please) does it.

1. Changes land on `main`, and the tests run.
2. If they pass, a pull request named `chore(main): release 0.11.0` is opened, or
   updated. It contains the new number in `package.json` and the new section of
   `CHANGELOG.md`.
3. It can wait. Each change that lands on `main` is added to it.
4. Merging it is the decision to release. The tests run again, then the tag
   `v0.11.0` and the GitHub release are created.

`package.json` is the only place where the number is written. The build reads it
and shows it on the home page, with the short hash of the commit.

To target the next release, include `Release-As: 0.11.0` in the body of a commit.

On the release pull request, the checks wait for a click on _Approve workflows to
run_, because it was opened by a workflow. They are optional: the same ones run
on `main` after the merge, before anything is released.

## Settings on GitHub, once

- **Settings > Actions > General > Workflow permissions**: tick _Allow GitHub
  Actions to create and approve pull requests_. Without it, step 2 fails.
- To put each release online with GitHub Pages:
  - **Settings > Pages > Source**: choose _GitHub Actions_;
  - **Settings > Secrets and variables > Actions > Variables**: add
    `DEPLOY_PAGES` with the value `true`. Without it, nothing is deployed.
  - The first time, or to publish `main` between two releases, run the _Release_
    workflow by hand from the Actions tab.

## Recorded stars

The stars of the atlas are recorded in `public/stars/`, so that they open without
the GitHub API. `pnpm snapshot` records them again. Set `GITHUB_TOKEN` to go over
60 requests an hour.
