# Release Notes — Paquetes v1.0.2

> **PRERELEASE** — tag `pkgs-v1.0.2`. No sustituye a `releases/latest` (ver README).
> Requiere app **0.6.0+** para la edición mediada de Aether Agents; el resto del
> catálogo sigue disponible para 0.5.2+.

## Novedades (5 paquetes nuevos — catálogo total: 13)

### Office Skills (`ecc:office-skills`) — terceros, Apache 2.0
Skills oficiales de **Anthropic** (repo `anthropics/skills`) para documentos Office:
- **docx**: crear y editar documentos Word con formato complejo
- **pptx**: presentaciones con layout, temas y notas
- **xlsx**: hojas de cálculo con fórmulas, formato y validaciones
Los scripts Python del upstream quedaron fuera (el formato de paquete solo admite `.md`); cada skill describe los flujos de trabajo.

### Testing Skills (`ecc:testing-skills`) — original, Apache 2.0
5 skills de testing escritas para Aether:
- **vitest-testing**: unit/integration con Vitest (mocking, async, coverage)
- **playwright-e2e**: E2E estable (selectores por rol, auto-waiting, fixtures, tracing)
- **pytest-testing**: fixtures, parametrize, monkeypatch, markers
- **tdd-workflow**: disciplina red-green-refactor y cuándo aplicar TDD
- **test-doubles**: mocks/stubs/fakes/spies — qué reemplazar y qué mantener real

### DevOps Skills (`ecc:devops-skills`) — original, Apache 2.0
5 skills de DevOps escritas para Aether:
- **github-actions-ci**: workflows con caching, matrices y seguridad de supply-chain
- **docker-containers**: Dockerfiles multi-stage, imágenes slim, healthchecks
- **docker-compose**: stacks locales con healthchecks y orden real de arranque
- **kubernetes-basics**: Deployments, Services, probes y rollouts seguros
- **release-automation**: SemVer, Conventional Commits, changelogs y rollback

### A11y & Perf Skills (`ecc:a11y-perf-skills`) — original, Apache 2.0
5 skills de accesibilidad y rendimiento escritas para Aether:
- **wcag-audit**: auditoría manual WCAG 2.2 AA (lo que las herramientas no ven)
- **semantic-html-a11y**: landmarks, headings, button vs link, ARIA con criterio
- **forms-accessibility**: labels, errores anunciados, focus y validación amable
- **web-performance**: Core Web Vitals (LCP/INP/CLS), imágenes y fuentes
- **react-performance**: medir primero, render discipline, listas y code splitting

### Aether Agents (`ecc:aether-agents`) — original, Apache 2.0 — requiere app 0.6.0+
4 subagentes con edición **mediada** (tarjeta Aceptar todo/Cancelar):
- **/docs**: documentador — README, ADRs y docs de API verificadas contra el código
- **/refactor**: refactorización segura por pasos atómicos con verificación
- **/test-writer**: tests reales con el framework del proyecto (no tests de decoración)
- **/commit**: mensajes Conventional Commits desde los cambios staged (solo lectura)

## Rotación de clave de firma

La clave original se firmó en un equipo que ya no está disponible: **par nuevo**
generado en `%USERPROFILE%\.aether-keys\` y pública embebida en la próxima
actualización de la app. **Impacto en usuarios: ninguno** — la URL del catálogo
vive fija en cada binario, así que las apps existentes siguen con `pkgs-v1.0.1`
(verificado con su clave anterior). La nueva clave y la URL `pkgs-v1.0.2` viajan
juntos en la siguiente release de la app.

## Verificación

- 124 tests en Rust (incluye B-catalog: el `index.json` del repo verifica contra la clave embebida) · 28 suites en Node · firma minisign verificada en el build.
