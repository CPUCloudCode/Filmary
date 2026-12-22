# Maintaining the GitHub repository

`main` is the default and integration branch. Changes go to `main` through pull requests from short-lived working branches and are squash-merged. The history of `main` stays linear. Releases are tags on commits of `main`.

## Branch rules

Under **Settings → Rules → Rulesets**, import the template [Protect main](../.github/rulesets/main.json) for the default branch. The rules forbid deletion and force pushes and require a linear history and PRs with passing checks and resolved review discussions. Squash is the only allowed merge method; merge commits and rebase merges are disabled in the repository settings, and working branches are deleted after merging. The bypass list stays empty. For maintenance by a single person, a PR with CI is enough. Once an independent maintainer can review regularly, set up a required approval.

The required check `foundation` from [Taleshelf checks](../.github/workflows/ci.yml) verifies every PR to `main` and every push to `main`. **GitHub Actions** is set as the source of the check.

## Running it in public

- Run GitHub Actions with a token that is read-only by default. Require approval of Actions runs for all external contributors. Before approving, check changes to workflows and executed build scripts in particular. External PRs run on GitHub-hosted runners with test data. Deployment credentials belong in separate, protected environments or in the release process outside the PR CI.
- Enable private vulnerability reporting, Dependabot alerts, secret scanning and push protection. Set up code scanning for JavaScript and TypeScript and review its findings. Dependabot version and security updates arrive as PRs to `main` and go through the same checks.
- Link releases to a tag on the matching commit of `main`, and include the full license text and the third-party notices when redistributing. [Elastic License 2.0](../LICENSE) · [Third-party notices](../THIRD_PARTY_NOTICES.md)

## Actions secrets

No secret is required for a release: the images use the workflow's own token, and a missing signing key only leads to unsigned app builds. All signing secrets are optional and listed in [Native apps](APPS.md#signing-secrets). `TALESHELF_TMDB_ACCESS_TOKEN` is only used by the manual browser run with real metadata ([Deployment](DEPLOYMENT.md#browser-run-with-real-metadata)). The production `.env.production` never goes to GitHub.

Before publishing a repository for the first time, privately review Git history, branches, tags, issues, PRs, Actions logs and artifacts. Changing the visibility also exposes earlier Actions logs. If a credential was actually committed, replace the credential first, then clean the affected history or provide a reviewed state in a new public repository. [GitHub on visibility](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility) · [Removing sensitive data from GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)
