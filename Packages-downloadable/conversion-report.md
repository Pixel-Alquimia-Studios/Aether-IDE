# Reporte de conversión ECC → paquete universal

- Fuente: `ECC-main`
- Fecha: 2026-11-28T01:46:25.837Z
- Paquete: `ecc:ecc-suite` v1.0.0 — `11` agentes incluidos, `60` excluidos, `311` skills
- sha256 del zip: `91c1250e18bb70577b45e62127ee3d2989f1cce2c6fd908059d9bda8d4c7106b`

## Agentes incluidos (11)

| Agent | Categoría | Tools ECC (todas read-only) |
|---|---|---|
| architect | arquitectura | Read, Grep, Glob |
| bengali-reviewer | calidad | Read, Grep, Glob |
| code-explorer | arquitectura | Read, Grep, Glob |
| comment-analyzer | lenguajes | Read, Grep, Glob |
| conversation-analyzer | lenguajes | Read, Grep |
| healthcare-reviewer | arquitectura | Read, Grep, Glob |
| homelab-architect | arquitectura | Read, Grep |
| network-architect | arquitectura | Read, Grep |
| network-config-reviewer | seguridad | Read, Grep |
| planner | arquitectura | Read, Grep, Glob |
| type-design-analyzer | general | Read, Grep, Glob |

## Agentes EXCLUIDOS (60) — y por qué

| Agent | Motivo |
|---|---|
| a11y-architect | requiere Write, Edit — no existe equivalente de solo lectura para Bash/Write |
| agent-evaluator | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| build-error-resolver | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| chief-of-staff | requiere Bash, Edit, Write — no existe equivalente de solo lectura para Bash/Write |
| code-architect | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| code-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| code-simplifier | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| commit-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| cpp-build-resolver | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| cpp-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| csharp-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| dart-build-resolver | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| database-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| django-build-resolver | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| django-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| doc-updater | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| docs-lookup | requiere mcp__context7__resolve-library-id, mcp__context7__query-docs — no existe equivalente de solo lectura para Bash/Write |
| e2e-runner | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| fastapi-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| flutter-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| fsharp-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| gan-evaluator | requiere Write, Bash, mcp__playwright__browser_navigate, mcp__playwright__browser_click, mcp__playwright__browser_take_screenshot, mcp__playwright__browser_snapshot, mcp__playwright__browser_type, mcp__playwright__browser_fill_form, mcp__playwright__browser_resize, mcp__playwright__browser_press_key — no existe equivalente de solo lectura para Bash/Write |
| gan-generator | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| gan-planner | requiere Write — no existe equivalente de solo lectura para Bash/Write |
| go-build-resolver | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| go-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| harmonyos-app-resolver | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| harness-optimizer | requiere Bash, Edit — no existe equivalente de solo lectura para Bash/Write |
| java-build-resolver | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| java-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| kotlin-build-resolver | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| kotlin-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| loop-operator | requiere Bash, Edit — no existe equivalente de solo lectura para Bash/Write |
| marketing-agent | requiere WebSearch, WebFetch — no existe equivalente de solo lectura para Bash/Write |
| mle-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| network-troubleshooter | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| opensource-forker | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| opensource-packager | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| opensource-sanitizer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| performance-optimizer | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| php-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| pr-test-analyzer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| python-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| pytorch-build-resolver | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| rag-pipeline-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| react-build-resolver | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| react-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| refactor-cleaner | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| ruby-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| rust-build-resolver | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| rust-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| security-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| seo-specialist | requiere WebSearch, WebFetch — no existe equivalente de solo lectura para Bash/Write |
| silent-failure-hunter | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| spec-miner | requiere Bash, Write — no existe equivalente de solo lectura para Bash/Write |
| swift-build-resolver | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| swift-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| tdd-guide | requiere Write, Edit, Bash — no existe equivalente de solo lectura para Bash/Write |
| typescript-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |
| vue-reviewer | requiere Bash — no existe equivalente de solo lectura para Bash/Write |

> Sin equivalente de solo lectura para Bash/Write/Edit: todo agente que los
> requiera queda fuera. Los built-ins de Aether (BugBot, SecBot, AuditBot,
> UxBot) NO pueden ser sobrescritos por paquetes (ids sin prefijo reservados).
