---
name: "GitHub Actions CI"
description: "Workflows for CI: triggers, caching, job matrices, artifact handling and supply-chain security for GitHub Actions"
---

# GitHub Actions CI

Fast, secure pipelines with GitHub Actions.

## Minimal solid workflow

```yaml
# .github/workflows/ci.yml
name: CI
on:
  push:
    branches: [main]
  pull_request:

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true     # supersede outdated runs on the same branch

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm            # caches ~/.npm keyed on package-lock.json
      - run: npm ci
      - run: npm run lint
      - run: npm test -- --coverage
      - run: npm run build
```

Principles: `npm ci` (never `npm install`) for reproducible installs; cache enabled via the setup action; `concurrency` to stop burning minutes on superseded pushes.

## Job matrices

```yaml
strategy:
  fail-fast: false
  matrix:
    os: [ubuntu-latest, windows-latest]
    node: [20, 22]
```

`fail-fast: false` — a Windows-only failure shouldn't hide the macOS results you could have had.

## Artifacts vs caching

| | Cache | Artifact |
|---|---|---|
| Purpose | Speed up later runs | Hand outputs to humans/jobs |
| Lives | Keyed, evictable | Downloadable, expiring |
| Example | `~/.npm`, cargo `target`, Playwright browsers | Test reports, built binaries, traces |

```yaml
- uses: actions/upload-artifact@v4
  if: failure()
  with:
    name: playwright-report
    path: playwright-report/
    retention-days: 7
```

## Supply-chain security (non-negotiable)

- **Pin third-party actions to a full commit SHA**, not a tag (`uses: actions/checkout@11bd719...` with the version in a comment). Tags are mutable; a compromised tag injects code into your pipeline.
- Restrict default `GITHUB_TOKEN` permissions per workflow: `permissions: contents: read` and grant more only where needed.
- Never `curl | bash` in CI steps; if unavoidable, verify a checksum.
- Dependabot/version bumps for actions in a dedicated PR cadence.

## Reusable pieces

- `workflow_call` for shared pipelines across repos; composite actions (`action.yml`) for multi-step snippets reused within an org.
- Secrets: scope them to environments (production deploy secrets behind an `environment:` with required reviewers).
- Fail fast, fail loud: make required status checks the gate; a green build nobody looks at is decoration.

## Common pitfalls

- **Snowflake CI**: steps that only work on the maintainer's machine — the CI IS the documentation; keep it boring and readable.
- **Cache abuse**: caching `node_modules` (instead of the package store) causes phantom bugs after dependency changes.
- **Secrets in logs**: `::add-mask::` or structured logging tokens; a leaked secret in a public log is a rotation, not a revert.
- **Long-running single job**: split lint/test/build into parallel jobs — wall-clock time drops to the slowest leg.
