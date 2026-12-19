---
name: "Playwright E2E"
description: "End-to-end browser testing with Playwright: resilient selectors, web-first assertions, fixtures, tracing and CI setup"
---

# Playwright E2E

Reliable end-to-end tests with Playwright: test what the user experiences, flake-free.

## Setup

```bash
npm i -D @playwright/test
npx playwright install          # browsers
npx playwright codegen          # record interactions to learn selectors
```

```ts
// playwright.config.ts
import { defineConfig } from '@playwright/test'

export default defineConfig({
  use: { baseURL: 'http://localhost:5173', trace: 'on-first-retry' },
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  webServer: { command: 'npm run dev', url: 'http://localhost:5173', reuseExistingServer: !process.env.CI },
})
```

## Selectors: user-facing first

```ts
// ✅ BEST: role + name (how users find things)
await page.getByRole('button', { name: 'Checkout' }).click()
await page.getByLabel('Email').fill('ada@example.com')
await page.getByText('Welcome back')

// ⚠️ LAST RESORT: test ids (when no semantic anchor exists)
await page.getByTestId('total-amount')

// ❌ AVOID: CSS/XPath tied to implementation
await page.locator('.btn-primary > span:nth-child(2)')
```

Priority: `getByRole` → `getByLabel`/`getByPlaceholder` → `getByText` → `getByTestId` → never brittle CSS chains. If a role selector fails, fix the app's accessibility (missing `<label>`, `<button>` as `div`) — the test found a real bug.

## Web-first assertions (auto-waiting)

```ts
// ✅ auto-retries until timeout — no sleeps, ever
await expect(page.getByRole('heading', { name: 'Order confirmed' })).toBeVisible()
await expect(page.getByTestId('total')).toHaveText('$42.00')

// ❌ NEVER: manual waits are flake magnets
await page.waitForTimeout(3000)
```

Everything waits up to the actionability timeout. A needed `waitForTimeout` means the app has a race condition — investigate instead of sleeping.

## Structure with fixtures

```ts
// fixtures.ts — shared setup as dependency injection
import { test as base } from '@playwright/test'

export const test = base.extend({
  loggedInPage: async ({ page }, use) => {
    await page.goto('/login')
    await page.getByLabel('Email').fill('ada@example.com')
    await page.getByLabel('Password').fill('secret')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await use(page)
  },
})
```

- Each test gets a fresh page/context — do not share state between tests.
- Test one user journey per test. Short tests isolate failures; long "scenarios" hide them.
- API calls for ARRANGEMENT are fine (`request.post` to seed data); assert through the UI.

## Debugging

```bash
npx playwright test --debug          # inspector: step through
npx playwright show-trace trace.zip  # time-travel of a failed run
```

`trace: 'on-first-retry'` gives you DOM snapshots, network and console for free on CI failures.

## CI essentials

- Run `npx playwright install --with-deps` in the CI job (Linux needs system deps).
- Use `retries: 2` on CI only — local runs must pass with zero retries or the suite is lying to you.
- Publish the HTML report (`npx playwright show-report`) as a CI artifact; failed traces ship inside it.

## Common pitfalls

- **Testing the backend through the frontend**: use API tests for data rules; E2E for journeys.
- **Coupling to exact network timing**: prefer `expect(...)` over intercepting unless stubbing third parties.
- **One giant test per feature**: split — failing step 12 hides steps 1–11 that also regressed.
- **Ignoring console errors**: add a page.on('pageerror') collector in a fixture; uncaught errors are real defects.
