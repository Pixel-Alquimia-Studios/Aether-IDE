---
name: "Web Performance"
description: "Core Web Vitals in practice: LCP, INP and CLS fixes, image and font strategy, and measuring before shipping"
---

# Web Performance

Performance is a feature with measurable UX and business impact. Work the Core Web Vitals — they map to what users actually feel.

## The three vitals and their usual culprits

| Metric | Feels like | Typical culprits |
|---|---|---|
| **LCP** ≤ 2.5 s | "This is slow to show" | Slow hero images, blocking fonts, no CDN, server TTFB |
| **INP** ≤ 200 ms | "Clicks feel laggy" | Long JS tasks, giant event handlers, hydration overload |
| **CLS** ≤ 0.1 | "The page jumps" | Images without dimensions, late fonts, injected banners |

## Images: usually 60% of the weight

```html
<img
  src="hero-800.avif"
  srcset="hero-400.avif 400w, hero-800.avif 800w, hero-1600.avif 1600w"
  sizes="(max-width: 600px) 400px, 800px"
  width="800" height="450"
  fetchpriority="high"
  alt="…">
```

- **AVIF/WebP** over JPEG/PNG; `loading="lazy"` for below-the-fold only (lazy LCP images make LCP WORSE).
- `width`+`height` (or `aspect-ratio`) reserves space → prevents CLS.
- `fetchpriority="high"` (and `<link rel="preload">` as fallback) for the hero image; make sure nothing competes with it.
- Serve properly sized files: a 400px slot never needs a 2000px asset.

## Fonts: stop blocking first paint

```html
<link rel="preload" href="/fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin>
```

```css
@font-face {
  font-family: Inter;
  src: url('/fonts/inter-var.woff2') format('woff2');
  font-display: swap;   /* text shows immediately with fallback */
}
```

- WOFF2 + subset to your glyph range (Latin-only sites rarely need 300 KB of glyphs).
- Variable fonts: one file, all weights.
- `font-display: swap` (or `optional`) kills the invisible-text problem; matching fallback metrics avoids CLS (`size-adjust`).

## JavaScript: ship less, split more

- Budget your JS; every dependency must justify its bytes (moment.js → dayjs = 70 KB saved).
- Route-based code splitting (`import()`) — the landing page should not ship the admin panel.
- Long tasks kill INP: split work with `scheduler.yield()`/`setTimeout` chunks; move heavy computation to a Web Worker.
- Hydration-heavy SPAs: measure INP on low-end devices (CPU throttle 4× in devtools) — desktop lies.

## CSS and third parties

- Critical CSS inline or `<link rel="preload">`; defer the rest.
- Third-party scripts (analytics, chat, ads) are often the real INP killer: load them with `defer`/`async`, from a worker (`partytown`) if invasive, and audit them quarterly.
- Preconnect to critical origins (`<link rel="preconnect" href="https://api.acme.com">`), preload only what's truly first.

## Measure: opinions lose to numbers

- **Lab**: Lighthouse + devtools performance panel (throttle CPU 4×, Fast 3G) — repeatable, good for CI budgets.
- **Field**: real user monitoring (CrUX, web-vitals JS lib) — lab scores lie; your users' p75 tells the truth.
- Set performance budgets in CI (Lighthouse CI) so regressions fail the build, not the quarter.

## Quick wins ranked by effort

1. Add `width`/`height` to every `<img>` (CLS, 10 minutes).
2. Compress/convert top-3 images to AVIF/WebP (LCP, 30 minutes).
3. `font-display: swap` + preload the main font (10 minutes).
4. Defer third-party scripts (INP).
5. Code-split the heaviest route (LCP/INP).
