# Reporte de conversión → paquetes universales (v0.6.0, Fase 5)

- Fecha: 2026-12-03T19:27:02.544Z
- Fuentes: `Packages-downloadable/sources/` (gitignored)
- Todos los zips incluyen `LICENSE` + `NOTICE.md` en su raíz
- Tag de release: `pkgs-v1.0.1`

## ECC Suite (`ecc:ecc-suite` v1.0.1)

- sha256: `bd19699738e8565b34bb5fc640cd1da7968a370caa58fb210a15f2dec94b7507`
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

- sha256: `5d9db99d59c03453b0cea6e947072b6959d582c5681d913ed000a1cecafd3145`
- Tamaño: 12 KB

### Animate CSS Skill (`ecc:animate-css-skill` v1.0.0)

- 1 skill (con animate.min.css v4.1.1 inline)
- Licencia: La skill se declara MIT en su README ("MIT - see LICENSE"), aunque el archivo LICENSE no venía en la instantánea de la fuente. La librería animate.css v4.1.1 empaquetada está licenciada bajo la Hippocratic License (ver https://github.com/animate-css/animate.css/blob/main/LICENSE).


## Anime.js Skills (`ecc:animejs-skills` v1.0.0)

- sha256: `13345af7f0fef37468211e4d9e4616952069771c87979e4a4ab6ed03caadf8d3`
- Tamaño: 13 KB

### Anime.js Skills (`ecc:animejs-skills` v1.0.0)

- 1 skill principal + 2 referencias (api-reference.md, examples.md)
- Licencia: El README upstream declara licencia MIT ("## License — MIT"), aunque el archivo LICENSE no venía en la instantánea de la fuente.


## GSAP Skills (`ecc:gsap-skills` v1.0.0)

- sha256: `e14d252a2487c5f0c290d8f82fdc2dbbb03ce866d4d17f2e1b4c8e905d13c941`
- Tamaño: 37 KB

### GSAP Skills (`ecc:gsap-skills` v1.0.0)

- 8 skills (gsap-core, gsap-frameworks, gsap-performance, gsap-plugins, gsap-react, gsap-scrolltrigger, gsap-timeline, gsap-utils)
- Licencia: MIT License — texto completo incluido en LICENSE (copiado literal del upstream).


## Impeccable (`ecc:impeccable` v1.0.0)

- sha256: `4c4bbfe2f138c18f9159a8243f49f298555cbf3136c3bda649424d2220eff701`
- Tamaño: 10 KB

### Impeccable (`ecc:impeccable` v1.0.0)

- 1 skill (instancia canónica .claude/skills/impeccable)
- Licencia: Apache License 2.0 — texto completo incluido en LICENSE (copiado literal del upstream), que también distribuye NOTICE.md.


## UI UX Pro Max Skill (`ecc:ui-ux-pro-max-skill` v1.0.0)

- sha256: `1cfb8e47da9ad94bcd2b03d0548061b7d36c2064795c5ac7437a865a05762d3a`
- Tamaño: 26 KB

### UI UX Pro Max Skill (`ecc:ui-ux-pro-max-skill` v1.0.0)

- 7 skills (banner-design, brand, design, design-system, slides, ui-styling, ui-ux-pro-max)
- Licencia: MIT License — texto completo incluido en LICENSE (copiado literal del upstream).


## Web Animation Skills (`ecc:web-animation-skills` v1.0.0)

- sha256: `b1acfec1ca954f6c751c7ab3608f35a1946485608580db6585bbabd1cd3e1ccb`
- Tamaño: 44 KB

### Web Animation Skills (`ecc:web-animation-skills` v1.0.0)

- 9 skills (60fps-animation, accessible-animation, ascii-animation, glassmorphism, gsap-web, lottie-animation, micro-interaction, page-transition-animation, svg-animation)
- Licencia: MIT License — texto completo incluido en LICENSE (copiado literal del upstream).


## PDF Coding (`ecc:pdf-coding` v1.0.0)

- sha256: `961bf480e33edc1ee954eb93431d800ef49fcae5f7deb2150d7103eadb2ffa56`
- Tamaño: 33 KB

### PDF Coding (`ecc:pdf-coding` v1.0.0)

- 1 skill principal (pdf) + 2 docs satélite (FORMS.md, REFERENCE.md) indexados como skills
- Licencia: Apache License 2.0 — texto completo incluido en LICENSE (LICENSE.txt de la propia skill, copiado literal). Atribución adicional en NOTICE.md, que incorpora el THIRD_PARTY_NOTICES.md del upstream.


## Catálogo

Paquetes: `ecc:ecc-suite`, `ecc:animate-css-skill`, `ecc:animejs-skills`, `ecc:gsap-skills`, `ecc:impeccable`, `ecc:ui-ux-pro-max-skill`, `ecc:web-animation-skills`, `ecc:pdf-coding`

Empaquetado por Aether IDE v0.6.0 (Packages-downloadable). El catálogo se firma con Minisign y la integridad de cada zip se ancla con sha256 en index.json.
