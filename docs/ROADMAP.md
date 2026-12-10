# Roadmap de Aether IDE

> Plan vivo. El detalle de lo SHIPPED está en [CHANGELOG.md](../CHANGELOG.md).
> Última revisión: post-v0.6.1.

---

## v0.7.0 — "El IDE se vuelve IDE" (en curso)

Cerra el hueco más grande (inteligencia de editor) saldando deudas viejas.

| # | Feature | Estado |
|---|---|---|
| 1 | Housekeeping: CHANGELOG.md, context.md real, limpieza de mockups, este roadmap | ✅ |
| 2 | **Búsqueda y reemplazo global** (`Ctrl+Shift+F`): regex, case, palabra completa, resultados por archivo, reemplazo individual/masivo con confirmación + checkpoint de Time Travel | 🔨 |
| 2b | **Reglas de proyecto**: `AGENTS.md` / `.aether/rules.md` inyectados al system prompt del chat y subagentes | 🔨 |
| 2c | **UTF-16 LE/BE + BOM**: detección, lectura y escritura preservando el encoding original (deuda v0.3.x) | 🔨 |
| 3 | **LSP fase 1 — diagnostics**: cliente stdio para servidores ya instalados (rust-analyzer, typescript-language-server, pyright, gopls), markers en Monaco, panel de Problemas y `get_diagnostics` para el agente (sin auto-descarga de servidores) | 🔨 |
| 4 | **Time Travel persistente** (SQLite) con retención configurable + tokens reales de subagentes y coste de sesión (deuda v0.3.x) | ⏳ |
| 5 | **Preview HTML aislado** (iframe sandbox sin acceso a Tauri/FS) para las skills de animación/UX | ⏳ |

Fuera de alcance para 0.7.0 (a propósito): MCP, DAP, auto-instalación de servidores LSP, temas desde Open VSX.

---

## v0.8.0 — "Ecosistema abierto" (candidato)

- **MCP client** con el modelo de permisos actual: allowlist por servidor, confirmación
  por herramienta, tainting para servidores remotos.
- **Actualizaciones de paquetes notificadas**: badge "N paquetes con actualización" + "Actualizar todo".
- **Spec pública del formato `ecc:`** (`docs/PACKAGE_FORMAT.md`) para que cualquiera publique.
- **Multi-firma**: N llaves públicas de editores verificados.
- **Metadatos enriquecidos** en el manifiesto (tags, capturas, fuente visible desde la tarjeta).
- 2-3 paquetes nuevos de skills (testing, devops, a11y/perf).

## Post-0.8 (backlog sin fecha)

- **DAP** (breakpoints/stepping) tras el LSP.
- **macOS y Linux** (Tauri + keyring + pty ya son multiplataforma; el trabajo es CI/notarización).
- **Temas de color** desde Open VSX (los VSIX de temas son JSON — extender el marketplace).
- **Búsqueda semántica local** de `@codebase` (embeddings con Ollama).
- **Workspaces remotos** (SSH/WSL/contenedores) y **Notebook mode**.
- **API de plugins propia** (sandbox JS/WASM con permisos declarativos).

## Housekeeping permanente

- `context.md` actualizado en cada minor.
- Tests E2E de humo (tauri-driver): abrir carpeta → escribir → chat → write del agente.
- Paridad i18n y batería verde son **condición de release**, no aspiración.
