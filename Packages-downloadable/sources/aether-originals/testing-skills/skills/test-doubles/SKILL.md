---
name: "Test Doubles"
description: "Mocks, stubs, fakes and spies: what to replace, what to keep real, and the anti-patterns that make tests lie"
---

# Test Doubles

A test double replaces a dependency so the test controls what that dependency returns. Choosing the right double — and knowing what NOT to replace — is what separates trustworthy suites from theater.

## The taxonomy

| Double | Behavior | Use for |
|---|---|---|
| **Stub** | Returns canned data | Inputs the test depends on |
| **Spy** | Records how it was called | Verifying a side effect (an email was "sent") |
| **Mock** | Pre-programmed expectations | Interactions that ARE the contract |
| **Fake** | Lightweight working implementation | In-memory DB, in-process queue |

Modern runners (vitest's `vi.fn()`, pytest's `monkeypatch`, jest) blur the names — the DECISION below matters more than the vocabulary.

## The one rule

> Mock **at architectural boundaries**: network, clock, filesystem, randomness, third-party services. Keep everything between the boundary and the unit **real**.

```
controller → service → pricing logic   ← keep REAL
                └──→ HTTP client       ← mock HERE
```

If you mock `service` while testing `controller`, and mock `pricing` while testing `service`, your integration points are only ever tested by production traffic.

## Decision guide

1. **Is the dependency deterministic and fast?** Use the real thing (pure functions, in-memory structures).
2. **Is it a boundary you own?** Wrap it behind a small interface; in tests, inject a fake (an in-memory repository beats a mocked ORM).
3. **Is it third-party with state you can't control?** Stub the client; assert only that the right call was made (spy), never the third party's internals.

## Verifying interactions: only when the interaction IS the requirement

```ts
// ✅ The email IS the observable requirement
expect(mailer.send).toHaveBeenCalledWith(expect.objectContaining({ to: 'ada@example.com' }))

// ❌ This test breaks on any internal refactor, and verifies nothing the user sees
expect(cache.get).toHaveBeenCalledTimes(2)
expect(logger.info).toHaveBeenCalledWith('fetching user')
```

Ask: *would a product owner care about this call?* If the answer is "they care that the email arrives" — assert the email, not the call chain.

## Fakes beat mocks for stateful dependencies

```ts
class FakeUserRepo implements UserRepo {
  private users = new Map<string, User>()
  async save(u: User) { this.users.set(u.id, u) }
  async get(id: string) { return this.users.get(id) ?? null }
}
```

A fake supports multi-step scenarios (save → update → get) without re-programming expectations per test, and survives refactors of the real implementation's internals.

## Anti-patterns

- **Mocking what you don't own deeply**: wrapping a third-party SDK in your own thin adapter and mocking THAT — upgrades stop being terrifying.
- **Over-specified tests**: `expect(exactly 3 calls, in this order, with these 7 args)` — brittleness disguised as rigor.
- **The testing pyramid upside-down**: a suite of 90% mocked integration-ish tests verifies the wiring of the mocks. Rebalance toward pure unit tests + a thin real E2E layer.
- **Mocking the unit under test's own methods** to make a test pass — the test now tests the mocks.
- **Shared mocks across files** with mutated behavior: define doubles per test file; global mock state leaks between tests.
