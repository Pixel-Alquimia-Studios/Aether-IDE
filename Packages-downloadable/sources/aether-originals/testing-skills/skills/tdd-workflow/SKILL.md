---
name: "TDD Workflow"
description: "Test-driven development discipline: red-green-refactor cycles, choosing the next test, and when TDD pays off"
---

# TDD Workflow

Test-driven development: write the test first, watch it fail, make it pass, then clean up.

## The cycle

```
RED    → write the smallest test that fails for the right reason
GREEN  → the simplest code that passes (resist "while I'm here")
REFACTOR → improve names, remove duplication — tests stay green
```

- Run the test before implementing: **watching it fail** proves the test can fail and points at the right gap. A test that never failed may be testing nothing.
- Commit (or checkpoint) at green. Each commit is a behavior, not a chore.

## Choosing the NEXT test

Order tests from the outside in, incrementally:

1. The simplest input that exercises the target behavior (`total()` of an empty cart = 0).
2. One representative example (one item → its price).
3. A generalization that forces real logic (two items, then discount).
4. Edge and error cases (negative qty, expired coupon).
5. Performance/robustness only when a requirement demands it.

Each new test should fail for a *different* reason than the previous one. If a "new" test passes immediately, you skipped a step — find the test between.

## Triangulation

When two examples are needed to force a generalization:

```python
def test_one_item():
    assert total([100]) == 100          # → return 100 (hardcoded)

def test_two_items():
    assert total([100, 50]) == 150      # now the hardcode must become a sum
```

This "triangulates" the real rule instead of guessing a clever implementation upfront.

## What TDD is NOT

- Not writing ALL tests first — that's designing on paper with extra steps.
- Not testing getters/setters or generated code.
- Not a substitute for integration tests: TDD units + a thin end-to-end layer is the healthy mix.

## When TDD pays off

| Great fit | Poor fit |
|---|---|
| Business rules with clear inputs/outputs | Exploratory UI work |
| Parsers, validators, calculations | One-off scripts |
| Bug fixes (reproduce first!) | Throwaway prototypes |
| Public APIs / libraries | Thin config glue |

**Bug fixes are the killer app for TDD**: write the failing test that reproduces the bug, then fix. The bug can never silently return.

## Refactor step rules

- Refactor only while green. Never mix "new behavior" and "cleanup" in one commit.
- Suggested order: rename for clarity → extract duplication → extract concept → move code.
- If refactoring breaks tests, the tests were over-specified — loosen them (test the contract, not the calls).
