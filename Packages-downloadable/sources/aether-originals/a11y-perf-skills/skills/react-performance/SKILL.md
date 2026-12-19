---
name: "React Performance"
description: "Fixing slow React apps: measuring first, render discipline, memoization that helps, lists, and code splitting"
---

# React Performance

Make React apps fast by measuring, then applying the right fix — not by sprinkling `memo` everywhere.

## Step 0: measure — always

- **React DevTools Profiler**: record the interaction, check "Highlight updates", look at commit durations and *why* a component re-rendered (the "Why did this render?" view in Profiler).
- **Chrome Performance panel** (CPU 4× throttle): is the problem JS time, layout thrash, or network?
- Suspect before you optimize: 80% of "slow React" is a data-fetch waterfall or an unkeyed list, not reconciliation.

## Render discipline: what triggers re-renders

A component re-renders when: its state changes, its parent re-renders (unless memoized), or its context value changes. Discipline:

- **Lift state to the smallest common scope**: a form input's state belongs in the form component, not the page component. The single most effective refactor: move `useState` down.
- **Memoize context values**: `useMemo` the `value` object of a Provider, and split contexts (frequent-changing state away from stable config) — otherwise every consumer re-renders on any change.
- **Component composition over prop drilling**: `children`/slots let a re-rendering parent swap content without re-rendering the subtree.

## Memoization: targeted, not prophylactic

```tsx
// ✅ expensive compute + stable deps
const rows = useMemo(() => filterAndSort(data, query), [data, query])

// ✅ callback identity matters for a memoized child or effect dependency
const onSelect = useCallback((id: string) => open(id), [open])

// ✅ memo the child that re-renders expensively while its props rarely change
const MemoRow = memo(Row)   // props must be actually stable — see useCallback above
```

Rules: memoize (1) genuinely expensive computations, (2) values passed to `memo` children or effect deps, (3) context provider values. Everything else is noise — `memo` on a 20-line component costs more than the render.

## Lists: the classics

- **Stable `key`** from data (id), never the array index — index keys cause wrong-state reuse on insert/delete.
- **Virtualize** long lists (react-window/virtuoso) beyond ~100 visible rows; rendering 5,000 nodes is the classic INP killer.
- Avoid per-row inline object/array props (`style={{...}}`, `columns={[...]}`) — new identities every render defeat `memo`.

## Data fetching: the waterfall problem

```tsx
// ❌ waterfall: page waits for parent fetch, then child fetch
// ✅ fetch what the route needs in parallel (loader / prefetch), render with it
```

- Prefetch in parallel at the route/layout level; avoid child-awaits-parent chains (each hop adds a full round trip).
- Cache and deduplicate requests (React Query/SWR/Router loaders) — a shared cache kills redundant network trips that both slow and clutter the UI.

## Code splitting & loading

- `React.lazy` + `Suspense` per route; keep the initial bundle to what the first screen needs.
- Pre-warm the next likely route (`import()` on hover/idle).
- Show **skeletons that match final layout** (prevents CLS) and keep transitions under ~200 ms so the UI feels instant.

## Anti-patterns checklist

- [ ] `useEffect` chaining that could be one derived `useMemo`
- [ ] New function identities in deps of memoized children
- [ ] State at the root that only one leaf uses
- [ ] `useMemo`/`useCallback` on cheap operations (cargo cult)
- [ ] Unvirtualized 1,000-row tables
- [ ] Optimizing before profiling
