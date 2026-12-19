---
name: "Semantic HTML for Accessibility"
description: "Accessible markup by default: landmarks, headings, buttons vs links, images and when ARIA helps or harms"
---

# Semantic HTML for Accessibility

The most accessible code is the HTML you get for free by using the right element. Semantics ARE the accessibility API.

## Landmarks and document structure

```html
<a href="#main" class="skip-link">Skip to content</a>
<header>
  <nav aria-label="Principal">…</nav>
</header>
<main id="main">
  <h1>Page topic</h1>
  <section aria-labelledby="s2">
    <h2 id="s2">Section title</h2>
  </section>
</main>
<footer>…</footer>
```

- Exactly **one `<h1>`** per page; heading levels never skip (`h2` → `h4` confuses navigation). Screen reader users navigate BY headings — headings are the table of contents.
- Use landmark elements (`header`, `nav`, `main`, `aside`, `footer`); add `aria-label` when a page has multiple of the same kind (two `<nav>`s).
- `<section>` needs an accessible name (a heading) to be useful; otherwise it's a `<div>`.

## Buttons vs links: the eternal confusion

| Element | When | Keyboard | Screen reader announces |
|---|---|---|---|
| `<button>` | Performs an action (open modal, submit, toggle) | Space **and** Enter | "button" |
| `<a href>` | Navigates somewhere (same page anchor or new URL) | Enter only | "link" |

A `<div class="btn" onclick>` is the classic failure: not focusable, no role, no keyboard support, invisible to AT. If styling is the only reason you avoid `<button>` — reset its styles instead.

## Images

```html
<img src="chart.png" alt="Sales grew 20% in Q3, led by EU region">   <!-- informative -->
<img src="divider.png" alt="">                                        <!-- decorative: EMPTY alt, not missing -->
<a href="report.pdf"><img src="pdf-icon.png" alt=""></a> Download report  <!-- icon + text: empty alt -->
```

- `alt=""` (decorative) and missing `alt` (announced as filename) are OPPOSITE signals — never drop the attribute.
- Informative alt describes *the information*, not the pixel content: "chart" tells nothing; the takeaway does.
- SVGs used as controls: `<svg role="img" aria-label="…">` or make the parent a labeled button.

## ARIA: the last resort, with rules

> **First rule of ARIA: don't use ARIA.** Native elements already do it. Reach for ARIA only when no native widget fits.

If you must build a custom widget (combobox, tabs, dialog):
1. Copy the **ARIA Authoring Practices** pattern exactly — roles, states, and the keyboard contract come as a package.
2. Manage `aria-expanded`, `aria-selected`, `aria-current` as STATE — stale state lies to users.
3. Never add `role="button"` to a `div` when you can add behavior to a `<button>`.
4. Test with an actual screen reader — `role=` in the DOM is not the same as announced behavior.

## Focus management

- After opening a modal: focus moves INTO it (first field or the dialog itself with `role="dialog"`, `aria-modal="true"`, label via `aria-labelledby`); focus is TRAPPED while open; returns to the trigger on close.
- After a route change in SPAs: move focus to the new view's heading (`tabindex="-1"` + `.focus()`), otherwise screen reader users stay on the old page's silence.
- Never remove focus outlines without a `:focus-visible` replacement.

## Quick wins checklist

- `<html lang="es">` set (and updated on language switch).
- Descriptive `title` per page.
- Form fields: `<label for>` always (see the forms skill for the deep dive).
- Tables: `<th scope="col|row">` for headers; `<caption>` for purpose.
- Video: captions; audio: transcript; media without either is content locked out.
