---
name: "WCAG Audit"
description: "How to audit a web interface for WCAG 2.2 accessibility: the POUR model, manual checks automated tools miss, and a triage checklist"
---

# WCAG Audit

Audit an interface for accessibility the way an experienced reviewer would: automated scans catch ~30% of issues; the rest need methodical manual checks.

## POUR: the lens for every check

| Principle | Question |
|---|---|
| **Perceivable** | Can users SENSE the content (screen reader, zoom, contrast)? |
| **Operable** | Can users ACT on everything with keyboard/voice/switch? |
| **Understandable** | Is the behavior predictable and errors explained? |
| **Robust** | Does it work with assistive tech via correct semantics? |

Target **WCAG 2.2 AA** (the legal baseline in most regulations): contrast ≥4.5:1 (text), ≥3:1 (large text/UI components), full keyboard operability, visible focus, no timing traps.

## The manual checks automation misses

1. **Keyboard-only pass** (unplug the mouse):
   - Every interactive element reachable with Tab, order follows visual/logical order.
   - Focus always visible (never `outline: none` without replacement).
   - No keyboard traps (modals must return focus on close; Esc works).
   - Skip link present on content-heavy pages.
2. **Screen reader pass** (NVDA/VoiceOver):
   - Page title announces context; landmarks (header/nav/main) structure the page.
   - Images have meaningful alt (or `alt=""` when decorative — both wrong and missing are failures).
   - Custom widgets announce role + state (dropdown says "expanded").
   - Dynamic updates (toasts, live search) are announced — `aria-live="polite"`.
3. **Zoom to 200–400%**: no content clipped, no horizontal scrolling for body content (reflow 1.4.10).
4. **Motion & timing**: animations honor `prefers-reduced-motion`; no auto-refresh that steals focus; session timeouts warn and extend.
5. **Forms**: every input has a programmatic label; errors are text next to the field, announced, and specific.

## Triage for findings

| Severity | Example | Action |
|---|---|---|
| **Critical** | Login unusable without mouse; form submits silently fail | Fix now — blocks entire flows |
| **Serious** | Contrast 3:1 on body text; unlabeled icon button | Fix this release |
| **Moderate** | Focus order confusing in one widget; missing skip link | Backlog with target date |
| **Minor** | Suboptimal but workable alt text phrasing | Opportunistic fix |

## Tool belt (assist, never replace)

- **axe DevTools / Lighthouse**: quick automated sweep (contrast, labels, ARIA misuse).
- **NVDA (Windows, free) / VoiceOver (macOS/iOS) / TalkBack (Android)**: real AT testing.
- **Contrast checkers** + devtools contrast info for every text/background pair.
- Keyboard + `Tab`/`Shift+Tab` alone finds half of all serious issues.

## Common failures seen in the wild

- `div` with `onclick` (no role, no keyboard) — use `<button>`.
- Placeholder as the only label.
- Focus lost after modal close or SPA route change.
- Color alone conveying state (red error without icon/text).
- Drag-only interactions with no keyboard alternative (WCAG 2.2, 2.5.7).
- Auto-playing carousels that can't be paused.

## Writing it up

Report as: **what** (element + state), **who it blocks** (which user group), **WCAG SC number**, **severity**, **suggested fix**. "Button X is unreachable by keyboard (2.1.1, Critical — blocks motor-impaired users from checkout)" is actionable; "accessibility is bad" is not.
