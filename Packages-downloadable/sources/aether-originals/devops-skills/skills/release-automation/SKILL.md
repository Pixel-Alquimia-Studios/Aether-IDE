---
name: "Release Automation"
description: "Versioning and shipping discipline: SemVer, conventional commits, changelogs, tags and reproducible artifacts"
---

# Release Automation

Ship releases that are predictable, traceable and boring to roll back.

## SemVer, applied honestly

`MAJOR.MINOR.PATCH`

- **PATCH**: bug fix with zero API/behavior change for consumers.
- **MINOR**: new, backwards-compatible functionality.
- **MAJOR**: breaking change — anything a consumer could depend on and now fails.

For applications (not libraries), use the same scheme to communicate *user-facing* impact; the pre-release suffix (`-beta.1`) marks staged rollouts.

## Conventional Commits: the machine-readable history

```
feat(editor): split view for two panes
fix(updater): handle 404 on latest.json
docs: rewrite download section
chore(release): bump v0.8.0
```

- `type(scope): summary` — imperative, ≤72 chars, no trailing period.
- Breaking changes: `feat!:` or a `BREAKING CHANGE:` footer — this is what drives the MAJOR bump automatically.
- The payoff: `standard-version`/`release-please`/`changesets` turn this history into versions + changelogs with zero manual curation.

## The release checklist (automate every line)

1. **Battery green**: full test suite + lint + build in CI on the release commit — never release from a laptop.
2. **Version bump** in every source of truth (config, manifests, lockfile) in ONE commit.
3. **Tag** the release commit: annotated tags (`git tag -a v1.2.0 -m "..."`); tags are immutable pointers — protect them.
4. **Build artifacts in CI** from the tag, with **SHA256 checksums** published next to each artifact.
5. **Changelog** entry generated from commits, reviewed by a human for tone.
6. **Publish** (or promote a staged rollout), then **smoke-test the shipped artifact** — the exact bytes users get.

## Reproducible artifacts

- Build from the tag in a clean environment (CI), never from a dirty working tree.
- Record provenance: commit SHA + workflow run URL in the release notes.
- Same input → same output: lockfiles pinned, base images digested where possible.
- Keep the previous release's artifacts available forever — rollback depends on them.

## Rollback: design it before you need it

- Applications: keep the previous version deployable with one command/action (previous tag, previous image, previous channel).
- Databases: migrations must be forward-compatible — ship expand → migrate → contract in separate releases when possible.
- Update channels: stage the rollout (internal → beta → stable) and watch error rates before full exposure.

## Common pitfalls

- **Releasing from a working tree** with uncommitted changes — the artifact matches no commit.
- **Hand-edited changelogs** that silently diverge from reality; generate, then review.
- **Tags that move**: a deleted-and-recreated tag invalidates every consumer's cache; never rewrite published tags.
- **No checksums**: users (and your updater) should verify the artifact bytes, not trust the host.
- **"We'll add rollback later"**: later is during the incident — too late.
