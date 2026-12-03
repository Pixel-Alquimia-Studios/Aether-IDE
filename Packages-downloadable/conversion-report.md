# Reporte de conversión → paquetes universales (v0.6.0, Fase 5)

- Fecha: 2026-12-03T18:24:40.754Z
- Fuentes: `Packages-downloadable/sources/` (gitignored)
- Todos los zips incluyen `LICENSE` + `NOTICE.md` en su raíz
- Tag de release: `pkgs-v1.0.1`

## ECC Suite (`ecc:ecc-suite` v1.0.1)

- sha256: `825ee16949939951744e22aca0734c0148d1122f9b346759587805242817fcbb`
- Tamaño: 1233 KB

**Agentes incluidos (13, 2 con edición mediada):**

- a11y-architect (arquitectura) ✏️
- architect (arquitectura)
- bengali-reviewer (calidad)
- code-explorer (arquitectura)
- comment-analyzer (lenguajes)
- conversation-analyzer (lenguajes)
- gan-planner (arquitectura) ✏️
- healthcare-reviewer (arquitectura)
- homelab-architect (arquitectura)
- network-architect (arquitectura)
- network-config-reviewer (seguridad)
- planner (arquitectura)
- type-design-analyzer (general)

**Agentes EXCLUIDOS (58) — y por qué:**

- agent-evaluator: requiere Bash — sin equivalente seguro como subagente
- build-error-resolver: requiere Bash — sin equivalente seguro como subagente
- chief-of-staff: requiere Bash — sin equivalente seguro como subagente
- code-architect: requiere Bash — sin equivalente seguro como subagente
- code-reviewer: requiere Bash — sin equivalente seguro como subagente
- code-simplifier: requiere Bash — sin equivalente seguro como subagente
- commit-reviewer: requiere Bash — sin equivalente seguro como subagente
- cpp-build-resolver: requiere Bash — sin equivalente seguro como subagente
- cpp-reviewer: requiere Bash — sin equivalente seguro como subagente
- csharp-reviewer: requiere Bash — sin equivalente seguro como subagente
- dart-build-resolver: requiere Bash — sin equivalente seguro como subagente
- database-reviewer: requiere Bash — sin equivalente seguro como subagente
- django-build-resolver: requiere Bash — sin equivalente seguro como subagente
- django-reviewer: requiere Bash — sin equivalente seguro como subagente
- doc-updater: requiere Bash — sin equivalente seguro como subagente
- docs-lookup: requiere mcp__context7__resolve-library-id, mcp__context7__query-docs — sin equivalente seguro como subagente
- e2e-runner: requiere Bash — sin equivalente seguro como subagente
- fastapi-reviewer: requiere Bash — sin equivalente seguro como subagente
- flutter-reviewer: requiere Bash — sin equivalente seguro como subagente
- fsharp-reviewer: requiere Bash — sin equivalente seguro como subagente
- gan-evaluator: requiere Bash, mcp__playwright__browser_navigate, mcp__playwright__browser_click, mcp__playwright__browser_take_screenshot, mcp__playwright__browser_snapshot, mcp__playwright__browser_type, mcp__playwright__browser_fill_form, mcp__playwright__browser_resize, mcp__playwright__browser_press_key — sin equivalente seguro como subagente
- gan-generator: requiere Bash — sin equivalente seguro como subagente
- go-build-resolver: requiere Bash — sin equivalente seguro como subagente
- go-reviewer: requiere Bash — sin equivalente seguro como subagente
- harmonyos-app-resolver: requiere Bash — sin equivalente seguro como subagente
- harness-optimizer: requiere Bash — sin equivalente seguro como subagente
- java-build-resolver: requiere Bash — sin equivalente seguro como subagente
- java-reviewer: requiere Bash — sin equivalente seguro como subagente
- kotlin-build-resolver: requiere Bash — sin equivalente seguro como subagente
- kotlin-reviewer: requiere Bash — sin equivalente seguro como subagente
- loop-operator: requiere Bash — sin equivalente seguro como subagente
- marketing-agent: requiere WebSearch, WebFetch — sin equivalente seguro como subagente
- mle-reviewer: requiere Bash — sin equivalente seguro como subagente
- network-troubleshooter: requiere Bash — sin equivalente seguro como subagente
- opensource-forker: requiere Bash — sin equivalente seguro como subagente
- opensource-packager: requiere Bash — sin equivalente seguro como subagente
- opensource-sanitizer: requiere Bash — sin equivalente seguro como subagente
- performance-optimizer: requiere Bash — sin equivalente seguro como subagente
- php-reviewer: requiere Bash — sin equivalente seguro como subagente
- pr-test-analyzer: requiere Bash — sin equivalente seguro como subagente
- python-reviewer: requiere Bash — sin equivalente seguro como subagente
- pytorch-build-resolver: requiere Bash — sin equivalente seguro como subagente
- rag-pipeline-reviewer: requiere Bash — sin equivalente seguro como subagente
- react-build-resolver: requiere Bash — sin equivalente seguro como subagente
- react-reviewer: requiere Bash — sin equivalente seguro como subagente
- refactor-cleaner: requiere Bash — sin equivalente seguro como subagente
- ruby-reviewer: requiere Bash — sin equivalente seguro como subagente
- rust-build-resolver: requiere Bash — sin equivalente seguro como subagente
- rust-reviewer: requiere Bash — sin equivalente seguro como subagente
- security-reviewer: requiere Bash — sin equivalente seguro como subagente
- seo-specialist: requiere WebSearch, WebFetch — sin equivalente seguro como subagente
- silent-failure-hunter: requiere Bash — sin equivalente seguro como subagente
- spec-miner: requiere Bash — sin equivalente seguro como subagente
- swift-build-resolver: requiere Bash — sin equivalente seguro como subagente
- swift-reviewer: requiere Bash — sin equivalente seguro como subagente
- tdd-guide: requiere Bash — sin equivalente seguro como subagente
- typescript-reviewer: requiere Bash — sin equivalente seguro como subagente
- vue-reviewer: requiere Bash — sin equivalente seguro como subagente

## Animate CSS Skill (`ecc:animate-css-skill` v1.0.0)

- sha256: `d1268f41a5ba43c8dcd64354eb3dedb82a4a134e5d262eb5893182e25fe0dfbb`
- Tamaño: 12 KB

### Animate CSS Skill (`ecc:animate-css-skill` v1.0.0)

- 1 skill (con animate.min.css v4.1.1 inline)
- Licencia: La skill se declara MIT en su README ("MIT - see LICENSE"), aunque el archivo LICENSE no venía en la instantánea de la fuente. La librería animate.css v4.1.1 empaquetada está licenciada bajo la Hippocratic License (ver https://github.com/animate-css/animate.css/blob/main/LICENSE).


## Anime.js Skills (`ecc:animejs-skills` v1.0.0)

- sha256: `013f276892222d8dfa0b2aaa3ed80351c921c56b77efee360dcfdea828484d72`
- Tamaño: 13 KB

### Anime.js Skills (`ecc:animejs-skills` v1.0.0)

- 1 skill principal + 2 referencias (api-reference.md, examples.md)
- Licencia: El README upstream declara licencia MIT ("## License — MIT"), aunque el archivo LICENSE no venía en la instantánea de la fuente.


## GSAP Skills (`ecc:gsap-skills` v1.0.0)

- sha256: `c72ab6811120dae28c60e51d81bbeb7bd89db86fd93be9eae25858f7be69239c`
- Tamaño: 37 KB

### GSAP Skills (`ecc:gsap-skills` v1.0.0)

- 8 skills (gsap-core, gsap-frameworks, gsap-performance, gsap-plugins, gsap-react, gsap-scrolltrigger, gsap-timeline, gsap-utils)
- Licencia: MIT License — texto completo incluido en LICENSE (copiado literal del upstream).


## Impeccable (`ecc:impeccable` v1.0.0)

- sha256: `3118a57c60392d6f8c6f632367d47b1fb318acc06b6a6ae140c9af2fef878b24`
- Tamaño: 10 KB

### Impeccable (`ecc:impeccable` v1.0.0)

- 1 skill (instancia canónica .claude/skills/impeccable)
- Licencia: Apache License 2.0 — texto completo incluido en LICENSE (copiado literal del upstream), que también distribuye NOTICE.md.


## UI UX Pro Max Skill (`ecc:ui-ux-pro-max-skill` v1.0.0)

- sha256: `f4e80cc02e4ff9e8165ff37e118114b95adfff75608322ad2e47260e31a4c7cd`
- Tamaño: 26 KB

### UI UX Pro Max Skill (`ecc:ui-ux-pro-max-skill` v1.0.0)

- 7 skills (banner-design, brand, design, design-system, slides, ui-styling, ui-ux-pro-max)
- Licencia: MIT License — texto completo incluido en LICENSE (copiado literal del upstream).


## Web Animation Skills (`ecc:web-animation-skills` v1.0.0)

- sha256: `90832153ed3197dbccac8db7280bdff74e89526e8a3c74551e208a9152f3c3da`
- Tamaño: 44 KB

### Web Animation Skills (`ecc:web-animation-skills` v1.0.0)

- 9 skills (60fps-animation, accessible-animation, ascii-animation, glassmorphism, gsap-web, lottie-animation, micro-interaction, page-transition-animation, svg-animation)
- Licencia: MIT License — texto completo incluido en LICENSE (copiado literal del upstream).


## Catálogo

Paquetes: `ecc:ecc-suite`, `ecc:animate-css-skill`, `ecc:animejs-skills`, `ecc:gsap-skills`, `ecc:impeccable`, `ecc:ui-ux-pro-max-skill`, `ecc:web-animation-skills`

Empaquetado por Aether IDE v0.6.0 (Packages-downloadable). El catálogo se firma con Minisign y la integridad de cada zip se ancla con sha256 en index.json.
