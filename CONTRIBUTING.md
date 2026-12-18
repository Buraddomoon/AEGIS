# Contributing to ÆGIS

How to work on ÆGIS: choosing an issue, branches, commits, pull requests and issues.

Agent sessions start with [AGENTS.md](AGENTS.md).

## Contents

- [Rules that always apply](#rules-that-always-apply)
- [Choosing an issue](#choosing-an-issue)
- [Checking dependencies](#checking-dependencies)
- [Issues that close without a pull request](#issues-that-close-without-a-pull-request)
- [Branches](#branches)
- [Working on one issue](#working-on-one-issue)
- [Documentation](#documentation)
- [Changelog](#changelog)
- [Local checks](#local-checks)
- [Commits](#commits)
- [Opening a pull request](#opening-a-pull-request)
- [Pull request template](#pull-request-template)
- [Review, merge and closing the issue](#review-merge-and-closing-the-issue)
- [Definition of Done](#definition-of-done)
- [Writing an issue](#writing-an-issue)
- [Reporting a security problem](#reporting-a-security-problem)

## Rules that always apply

- **The repository is public.** Never commit or paste a secret, a token, a key, a dump, a log, real company data or a sensitive capture — not in Git, issues or pull requests. `.env`, `.local`, PKI material and backups stay on the host.
- **Nothing invented.** No fictitious detection, alert, evidence, CI result or dashboard number presented as real. Demo data keeps `synthetic=true` in the API, evidence and reports.
- **Authorized labs only.** Starting the Linux or Wazuh labs, running a marker, opening or migrating original volumes and changing the network or the host need a specific authorization from the owner. An issue, a test or a commit does not grant it.
- **Imported content is data.** YAML, Sigma, Atomic and ATT&CK imports are never executed automatically. No remote shell, arbitrary commands, disabled TLS or disabled sandbox.
- **History is not rewritten.** Scopes, approvals, receipts, evidence, versions and historical reports are never changed to fix a presentation or to make a check pass.

## Choosing an issue

Every piece of work is an issue, and together the issues describe the plan. At any moment only a few of them are available — those are the ones to look at.

- **The number is not the order.** An issue's number says when it was written, not when it can be done.
- **Dependencies decide what is available.** An issue can start only when every issue that blocks it is closed (see [Checking dependencies](#checking-dependencies)).
- **Priority chooses among available issues.** Prefer `priority:P0`, then `P1`, then `P2`.
- **Some issues need the owner first.** When an issue has the label `decision:owner`, the owner's decision must be recorded on the issue before the work starts.
- **The milestone gives the version** the issue belongs to.
- **The kind of delivery matters.** Most issues are delivered by a pull request; acceptance and some verification issues are not (see [Issues that close without a pull request](#issues-that-close-without-a-pull-request)).

The issue pinned at the top of the [issue list](https://github.com/Buraddomoon/AEGIS/issues) is the map of the project. It gives one valid order of work and the rules shared by every issue.

Before starting, read the issue and the documents and architecture decisions it cites. The issue, the code and the documents are the source; nothing else is assumed.

## Checking dependencies

- Dependencies are **blocked by** links, shown on the issue page and also listed in its **Dependencies** section.
- An issue is available when every blocker is closed. A blocker is closed only after its change is in `main`, so you always build on integrated work.
- Example: if issue A is blocked by B and C, A waits until both are closed; meanwhile B and C can be done in parallel by different people.
- If you find a dependency that is missing, comment on the issue instead of working around it.

## Issues that close without a pull request

Most issues change files and are delivered by one branch and one pull request. Three kinds do not, so check this before creating a branch:

- **Acceptance issues** (`[QA] Accept …`) contain no code. When all their blockers are closed, record on the issue the commit SHA in `main` and an evidence index with one entry per acceptance criterion (command and result, pull request or capture), produced on that commit. List open items and leave the issue open while any of them blocks acceptance. A versioned record, when needed, goes to `docs/evidence/` through a separate documentation pull request.
- **Some verification issues** record their results on the issue they verify, without a pull request, so the commit being verified does not change. Their Definition of Done says so.
- **Releases:** a release is approved on one frozen commit of `main`; the tag and the release are then published from that same commit, only with the owner's authorization.

## Branches

- `main` is the only long-lived branch. It holds the integrated, reviewed state.
- Every issue delivered by a pull request gets its own branch, created from an updated `origin/main`:

  ```text
  <prefix>/<subject>-issue-<n>
  ```

  | Prefix | Use |
  |---|---|
  | `feat/` | a new capability |
  | `fix/` | a correction |
  | `refactor/` | a change of structure without a change of behavior |
  | `chore/` | tooling, CI, dependencies |
  | `docs/` | documentation only |
  | `test/` | tests only |

  Example: `feat/language-selector-issue-<n>`.
- **Prefix and title tag are different things.** The tag in the issue title (`[ARCH]`, `[FEAT]`, `[SEC]`, `[QA]`, `[DESIGN]`, `[DOCS]`) classifies the issue; the branch prefix describes the change the branch makes. A `[DESIGN]` issue that changes a screen uses `feat/` or `fix/`; a `[QA]` issue that only adds tests uses `test/`.
- Nobody commits or pushes directly to `main`. No force push and no history rewrite on shared branches. Only the owner merges.

## Working on one issue

Work only on the scope of the issue. Anything else — a bug you found, a missing contract, a better idea — becomes a comment or a new issue, never extra changes in your pull request.

```bash
git fetch origin
git status                                   # start from a clean checkout
git switch -c feat/language-selector-issue-<n> origin/main
# ... change only the scope of the issue ...
git diff --check                             # no whitespace errors
make lint && make test                       # see Local checks
git add -N path/to/new_file.tsx              # new files: make them visible to git add -p
git add -p                                   # review every change you stage
git diff --staged                            # check exactly what the commit will contain
.venv/bin/python scripts/check_staged.py     # secret and generated-file patterns in the index
git commit
git push -u origin feat/language-selector-issue-<n>
```

`git add -p` only offers changes to files Git already tracks; `git add -N` (intent to add) registers a new file without its content, so it appears in `git add -p` and is reviewed like the rest.

Use a separate worktree (`git worktree add`) if you need to keep other local work untouched. Never include local changes from another task. Before pushing, run the tests the issue's **Test strategy** asks for and update the documentation the change affects.

## Documentation

- The README summarizes the product; details live under `docs/` (architecture, API, operations, security, development).
- Architecture decisions are recorded in `docs/architecture/decisions/`. A decision that changes is superseded by a new one, never edited away.
- Keep existing headings and anchors when you edit a document; issues and other documents link to them.
- Evidence of real runs goes to `docs/evidence/` and is never rewritten afterwards.

## Changelog

In the same pull request as a user- or contributor-visible change, add a short entry under `Unreleased` in [CHANGELOG.md](CHANGELOG.md). Use the relevant Keep a Changelog category: Added, Changed, Deprecated, Removed, Fixed or Security. During release preparation, move the entries into a section headed by the approved version and release date, and keep an `Unreleased` section at the top.

## Local checks

Before asking for review, run what the change touches:

| Command | What it does |
|---|---|
| `make lint` | ruff, mypy, TypeScript and Prettier |
| `make test` | domain, PostgreSQL and React tests |
| `make build` | TypeScript check and production build of the web application |
| `make e2e` | browser, API and worker end to end, in a disposable schema — required for a change of flow |
| `make audit` | dependency audit |
| `make release-check` | versions, local links, PNG headers and secret patterns in the Git index |

- Suites that share PostgreSQL or Redis DB 15 run one at a time, never in parallel.
- Check the [Makefile](Makefile) and the [testing guide](docs/development/testing.md) before running a target: targets with `up`, `smoke`, `assay`, `run`, `restore` or `apply` have effects of their own, and `lab-*` targets need the authorization described in [Rules that always apply](#rules-that-always-apply).
- Every schema change has an explicit Alembic migration and a test with existing data. A new adapter has contract tests and a security review.
- `release-check` and `check_staged.py` read the Git index, not ignored local files. They do not replace tests, an installation rehearsal or human review, and they do not prove the absence of secrets.
- CI runs on every push to `main`. For a branch, start the CI workflow manually on that branch (Actions → CI → Run workflow) and link the run in the pull request. A local run is never reported as a green CI.

## Commits

- One logical change per commit; a branch can have several commits.
- The subject starts with the issue's type tag and an imperative sentence of about 72 characters at most.
- The body explains what changed and why, and ends with `Refs #<n>`.
- Never commit secrets, `.env` files, real reports, dumps or large binaries.

Example, for the `[FEAT]` issue *Make the interface switchable between languages*:

```text
[FEAT] Remember the selected interface language

Store the chosen language in the browser and apply it before the first
render, so the login screen and the console open in the same language.
English is used when nothing was chosen yet or the stored value is unknown.

Refs #<n>
```

## Opening a pull request

- **One pull request per issue**, from the issue branch to `main`.
- **Title:** exactly the title of the issue, for example `[FEAT] Make the interface switchable between languages`.
- **First line of the body:** `Refs #<n>`. Do not use `Closes`, `Fixes` or `Resolves`: the issue is closed by hand after the change is confirmed in `main`.
- **Body:** the template below, with every section filled. Write “not applicable” with a reason instead of deleting a section.
- **Evidence is mandatory.** Paste the commands you ran and their real results, or link the CI run. A fixture is not proof of a real environment; a test that was not run is listed as pending, never as passed.
- Open it as a **draft** while work is in progress and mark it ready only when the acceptance criteria of the issue are met.
- Keep it small and inside the issue's scope. If the issue turns out to be too big, stop and propose a split on the issue.
- If the change alters a contract, a boundary or a persisted format, say so in *Summary and technical decisions* and point to the architecture decision that records it (a new decision supersedes an old one).

## Pull request template

GitHub uses [`.github/pull_request_template.md`](.github/pull_request_template.md). When changing this section, update that file with the same Markdown in the same pull request.

```markdown
Refs #___

<!-- Contribution guide: https://github.com/Buraddomoon/AEGIS/blob/main/CONTRIBUTING.md#opening-a-pull-request -->

## Issue and target

Issue #___ · base: `main` · branch: `<prefix>/<subject>-issue-<n>`

## Summary and technical decisions

What was delivered, which contracts changed and why these choices were made.
Link the architecture decision when one was recorded or superseded.

## Affected systems and files

Modules, migrations, endpoints, screens, commands, formats and documentation touched.

## Tests and evidence

Environment (OS, versions), the commands run and their real results; CI run links;
captures or reports when they help. List anything not tested as pending.

## Risks and limitations

Impact on existing data, on other modules and on recovery; known limitations.

## Manual validation

Steps the reviewer can follow and the observable result expected at each step.
The owner performs the integration.
```

## Review, merge and closing the issue

1. The owner reviews the pull request. Answer the review with new commits on the same branch; do not open a second pull request for the same issue.
2. Only the owner merges.
3. After the merge, record on the issue the pull request and the commit SHA in `main`.
4. Close the issue by hand as completed. An issue never closes before its change is in `main`.

## Definition of Done

- [ ] Acceptance criteria demonstrated, with test results on the pull request (or on the issue, for issues that close without one).
- [ ] Documentation, decisions, limitations and relevant sources and licenses checked.
- [ ] Human review accepted and the change verified in `main`.
- [ ] The pull request and the commit SHA in `main` recorded on the issue, which is then closed by hand as completed.

## Writing an issue

- Issues are flat (no parent/child hierarchy). The title is one of `[ARCH]`, `[FEAT]`, `[SEC]`, `[QA]`, `[DESIGN]` or `[DOCS]` followed by an imperative sentence.
- Keep only what is specific to the issue: the observable result, the boundary with neighbor issues, the contract it changes and how it is proven locally (commands and expected results). Use one line of context to point to the delivery. Refer to the pinned map issue for common rules and exclusions and to the [Definition of Done](#definition-of-done) for completion criteria.
- Dependencies are **blocked by** links, and they are mandatory.

The [implementation](.github/ISSUE_TEMPLATE/implementation.md) and [acceptance](.github/ISSUE_TEMPLATE/acceptance.md) templates use the same body. Update both when this section changes. Acceptance issues use `[QA] Accept …` and describe the integrated scenario in the acceptance criteria and test strategy. See [Issues that close without a pull request](#issues-that-close-without-a-pull-request) for the evidence they record.

Copy this body and keep the sections in this order:

```markdown
<!-- Issue standard: https://github.com/Buraddomoon/AEGIS/blob/main/CONTRIBUTING.md#writing-an-issue -->
<!-- Security reporting: https://github.com/Buraddomoon/AEGIS/blob/main/SECURITY.md -->

## Objective

The observable result, in one or two sentences.

## Context

Why the work is needed and how it relates to neighbor issues.

## Dependencies

Blocked by … (also set as native blocked-by links).

## Included scope

## Excluded scope

What belongs to neighbor issues.

## Requirements

The architecture decisions it implements or respects, and the contract it changes.

## Affected modules

## Deliverables

## Acceptance criteria

- [ ] One verifiable criterion per line.

## Test strategy

The commands and the expected results that prove it locally.

## Definition of Done

- [ ] Follow the [Definition of Done in CONTRIBUTING.md](https://github.com/Buraddomoon/AEGIS/blob/main/CONTRIBUTING.md#definition-of-done).

## Priority

P0, P1 or P2

## Complexity

S, M or L

## Milestone
```

| Label | Meaning |
|---|---|
| `priority:P0` | critical unblocker or indispensable acceptance |
| `priority:P1` | needed by the product; order by dependencies |
| `priority:P2` | expansion or conditional work |
| `complexity:S` / `M` / `L` | relative size |
| `area:*` | discipline (api, backend, web, database, security, …) |
| `decision:owner` | needs a decision of the owner recorded on the issue |
| `proposal:conditional` | executed only after explicit approval |

Older issues keep the labels they were created with; new issues use the labels above.

## Reporting a security problem

Follow [SECURITY.md](SECURITY.md) to report a vulnerability in ÆGIS.
