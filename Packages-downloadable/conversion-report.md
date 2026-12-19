# Reporte de conversión → paquetes universales (v0.6.0, Fase 5)

- Fecha: 2026-12-19T02:28:43.509Z
- Fuentes: `Packages-downloadable/sources/` (gitignored)
- Todos los zips incluyen `LICENSE` + `NOTICE.md` en su raíz
- Tag de release: `pkgs-v1.0.2`

## ECC Suite (`ecc:ecc-suite` v1.0.1)

- sha256: `4d6b9e04f94e3b4ab687b96e37cad66844f5639e841a67d7fc167d40e22170e1`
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

- sha256: `01abfab9fff9f135575aad4daf66aea62bd24bbbdb22e00adc51d07e73eeaed3`
- Tamaño: 12 KB

### Animate CSS Skill (`ecc:animate-css-skill` v1.0.0)

- 1 skill (con animate.min.css v4.1.1 inline)
- Licencia: La skill se declara MIT en su README ("MIT - see LICENSE"), aunque el archivo LICENSE no venía en la instantánea de la fuente. La librería animate.css v4.1.1 empaquetada está licenciada bajo la Hippocratic License (ver https://github.com/animate-css/animate.css/blob/main/LICENSE).


## Anime.js Skills (`ecc:animejs-skills` v1.0.0)

- sha256: `c08562697050ee1646300225736ac8f2f693cfd77ec60cd39c6b6ac52b790542`
- Tamaño: 13 KB

### Anime.js Skills (`ecc:animejs-skills` v1.0.0)

- 1 skill principal + 2 referencias (api-reference.md, examples.md)
- Licencia: El README upstream declara licencia MIT ("## License — MIT"), aunque el archivo LICENSE no venía en la instantánea de la fuente.


## GSAP Skills (`ecc:gsap-skills` v1.0.0)

- sha256: `381aff87652e64c133de3a8d99f49d868bf80117e2e40e14b8ebb84f74bac8ff`
- Tamaño: 37 KB

### GSAP Skills (`ecc:gsap-skills` v1.0.0)

- 8 skills (gsap-core, gsap-frameworks, gsap-performance, gsap-plugins, gsap-react, gsap-scrolltrigger, gsap-timeline, gsap-utils)
- Licencia: MIT License — texto completo incluido en LICENSE (copiado literal del upstream).


## Impeccable (`ecc:impeccable` v1.0.0)

- sha256: `b06ef7400c4ad647a8d63bf489b4d622d368783433e8a047299785a2ba9dff66`
- Tamaño: 10 KB

### Impeccable (`ecc:impeccable` v1.0.0)

- 1 skill (instancia canónica .claude/skills/impeccable)
- Licencia: Apache License 2.0 — texto completo incluido en LICENSE (copiado literal del upstream), que también distribuye NOTICE.md.


## UI UX Pro Max Skill (`ecc:ui-ux-pro-max-skill` v1.0.0)

- sha256: `d622841c9f0a4bf216d01d84710a8eb3467bddde60245ddd56dc8ad6b4b833d6`
- Tamaño: 26 KB

### UI UX Pro Max Skill (`ecc:ui-ux-pro-max-skill` v1.0.0)

- 7 skills (banner-design, brand, design, design-system, slides, ui-styling, ui-ux-pro-max)
- Licencia: MIT License — texto completo incluido en LICENSE (copiado literal del upstream).


## Web Animation Skills (`ecc:web-animation-skills` v1.0.0)

- sha256: `b5dab03dd31898d49436f1a13801e1326ecc37e879114f1576d877d00693cc36`
- Tamaño: 44 KB

### Web Animation Skills (`ecc:web-animation-skills` v1.0.0)

- 9 skills (60fps-animation, accessible-animation, ascii-animation, glassmorphism, gsap-web, lottie-animation, micro-interaction, page-transition-animation, svg-animation)
- Licencia: MIT License — texto completo incluido en LICENSE (copiado literal del upstream).


## PDF Coding (`ecc:pdf-coding` v1.0.0)

- sha256: `1be12e0ee4075059e15d3921574ac76f523a25173b9d7e0a0d842725a2feb0c0`
- Tamaño: 33 KB

### PDF Coding (`ecc:pdf-coding` v1.0.0)

- 1 skill principal (pdf) + 2 docs satélite (FORMS.md, REFERENCE.md) indexados como skills
- Licencia: Apache License 2.0 — texto completo incluido en LICENSE (LICENSE.txt de la propia skill, copiado literal). Atribución adicional en NOTICE.md, que incorpora el THIRD_PARTY_NOTICES.md del upstream.


## Office Skills (`ecc:office-skills` v1.0.0)

- sha256: `cc942a4d987a15bfc8e5001cfdefcae290a3be691e2c2a78b66db887218d9e5a`
- Tamaño: 40 KB

**Skills incluidas (3):** docx, pptx, xlsx

Scripts Python del upstream excluidos (el formato solo admite .md).

## Testing Skills (`ecc:testing-skills` v1.0.0)

- sha256: `30ef1dae763498dca3fc5d13902e7b50aaa8e2445178183e144a7eb917367446`
- Tamaño: 14 KB

**Skills originales incluidas (5):** playwright-e2e, pytest-testing, tdd-workflow, test-doubles, vitest-testing

## DevOps Skills (`ecc:devops-skills` v1.0.0)

- sha256: `a5148a79674f6432d8fa6621353fbad9844e2d9bb67ab7096fd7341d81aecb9c`
- Tamaño: 13 KB

**Skills originales incluidas (5):** docker-compose, docker-containers, github-actions-ci, kubernetes-basics, release-automation

## A11y & Perf Skills (`ecc:a11y-perf-skills` v1.0.0)

- sha256: `ad59c4e931668aa7ee8bec3c24136f9b5621aa802efad314444d126a94e53b3f`
- Tamaño: 14 KB

**Skills originales incluidas (5):** forms-accessibility, react-performance, semantic-html-a11y, wcag-audit, web-performance

## Aether Agents (`ecc:aether-agents` v1.0.0)

- sha256: `59a379c4b2553a350fea71c1f6370e64736edfd1afe3b7dac68619bd43cd22de`
- Tamaño: 11 KB

**Agentes originales incluidos (4):**

- Commit Helper ✏️
- Docs Writer ✏️
- Refactor Bot ✏️
- Test Writer ✏️

## Catálogo

Paquetes: `ecc:ecc-suite`, `ecc:animate-css-skill`, `ecc:animejs-skills`, `ecc:gsap-skills`, `ecc:impeccable`, `ecc:ui-ux-pro-max-skill`, `ecc:web-animation-skills`, `ecc:pdf-coding`, `ecc:office-skills`, `ecc:testing-skills`, `ecc:devops-skills`, `ecc:a11y-perf-skills`, `ecc:aether-agents`

Empaquetado por Aether IDE v0.6.0 (Packages-downloadable). El catálogo se firma con Minisign y la integridad de cada zip se ancla con sha256 en index.json.
