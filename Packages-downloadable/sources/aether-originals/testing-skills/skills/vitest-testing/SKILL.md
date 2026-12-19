---
name: "Vitest Testing"
description: "Unit and integration testing with Vitest: setup, mocking, async, coverage and watch workflows for Vite projects"
---

# Vitest Testing

Write fast, reliable unit and integration tests with Vitest (the default test runner for Vite-based projects).

## Setup

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node', // or 'jsdom' / 'happy-dom' for DOM code
    globals: false,       // prefer explicit imports for clarity
    coverage: { provider: 'v8', reporter: ['text', 'lcov'] },
  },
})
```

Install: `npm i -D vitest` (+ `jsdom` if testing DOM code). Reuse your app's `vite.config.ts` plugins automatically, or define a separate `vitest.config.ts`.

## Core patterns

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { calculateTotal } from './pricing'

describe('calculateTotal', () => {
  it('sums item prices and applies discount', () => {
    expect(calculateTotal([{ price: 100 }, { price: 200 }], { discount: 0.1 })).toBe(270)
  })

  it('returns 0 for an empty cart', () => {
    expect(calculateTotal([], { discount: 0.1 })).toBe(0)
  })
})
```

- One `describe` per unit, one `it` per behavior. Name behaviors, not functions: `it('rejects expired coupons')` beats `it('works')`.
- **Arrange–Act–Assert**: three blocks, visible in every test. If you need comments to see them, simplify the test.
- Test the observable result, never internals. If a test breaks on a pure refactor, it was testing implementation.

## Mocking

```ts
// Mock a module
vi.mock('./api', () => ({ fetchUser: vi.fn() }))
import { fetchUser } from './api'

// Spy on an object method
const spy = vi.spyOn(console, 'error').mockImplementation(() => {})

// Fake timers for code that sleeps or schedules
vi.useFakeTimers()
```

Rules:
- Mock **boundaries** (network, clock, filesystem, randomness), never the unit under test's internals.
- Prefer `vi.fn()` injected as a dependency over `vi.mock` module interception when the code allows injection — it reads better and survives refactors.
- Always `vi.restoreAllMocks()` in `afterEach` (or use `unstubAllEnables: true` in config) to avoid cross-test leakage.

## Async testing

```ts
it('resolves with the user', async () => {
  const user = await getUser(1)
  expect(user.name).toBe('Ada')
})

it('rejects on 404', async () => {
  await expect(getUser(999)).rejects.toThrow(/not found/i)
})
```

Never forget `await` on async assertions — a floating promise makes the test pass vacuously.

## Parameterized tests

```ts
it.each([
  ['2024-01-01', 1],
  ['2024-12-31', 366],
])('day of year of %s is %i', (date, expected) => {
  expect(dayOfYear(date)).toBe(expected)
})
```

Use `it.each` when several cases share structure — but only when each case would otherwise be a duplicate test, not to hide distinct behaviors.

## Watch workflow

- `vitest` (watch) during development; `vitest run` in CI.
- `vitest related <files>` runs only tests affected by changed files — wire it into pre-commit hooks for fast feedback.
- `vitest --coverage` before asking "is this tested?"; but chase meaningful assertions, not percentage.

## Common pitfalls

- **Shared mutable state** between tests via module-level variables — reset in `beforeEach`.
- **Testing through the mock instead of the real path**: if everything is mocked, the test verifies your mocks.
- **Snapshot abuse**: use `toMatchSnapshot` only for genuinely opaque output (serialized trees); prefer explicit `expect` for anything a human should read.
- **Conditional logic in tests** (`if`/loops): extract to `it.each` cases or split tests — tests are specs, not programs.
