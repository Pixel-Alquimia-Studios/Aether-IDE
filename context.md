# Contexto del Proyecto — Aether IDE

> Referencia rápida para humanos y agentes de IA. **Última actualización: v0.7.1.**

---

## 1. ¿Qué es?

**Aether IDE** es un IDE de escritorio (estilo VS Code, orientado a Windows) con un
**gateway de IA multi-proveedor** integrado. Programación asistida: chat conversacional,
**modo agente** que edita archivos reales, **subagentes de análisis y edición** (`/qa`,
`/security`, `/audit`, `/ux` y agentes de paquetes), **Agent Time Travel** (rollback de
ediciones), autocompletado en línea y edición asistida con diff. Todo corre **localmente**;
las API keys viven en el **keychain del SO** (Credential Manager / Keychain), nunca en
archivos planos.

- **Autor:** MBX — Pixel Alquimia Studios
- **Versión actual:** `0.7.1` (única fuente: `src-tauri/tauri.conf.json`; `package.json`
  y `Cargo.toml` se bump-ean junto a ella)
- **Licencia:** Apache 2.0
- **Idiomas de la UI:** Español, Inglés, Português (Brasil) — paridad forzada por
  `scripts/test-i18n-parity.mjs` sobre `src/lib/i18n.ts`

---

## 2. Arquitectura

**Frontend:** React + TypeScript + Vite, estado con Zustand (`src/stores/`), Monaco Editor,
Tailwind. Puntos clave:

| Módulo | Rol |
|---|---|
| `src/stores/agentStore.ts` | Bucle de herramientas del agente/subagentes, aprobaciones (C1), Time Travel, `ask_user` |
| `src/stores/editorStore.ts` | Pestañas, guardado con conflictos (B-03), baseline `savedContent` |
| `src/stores/workspaceStore.ts` | Árbol de archivos, watcher, cierre de pestañas huérfanas (B-12) |
| `src/lib/agent/tools.ts` | Herramientas del agente (`read_file`, `write_file`, `delete_file`, `ask_user`, web, skills…) |
| `src/lib/agent/permissions.ts` | Permisos por workspace: `write` / `execute` / `packages` — fail-closed |
| `src/lib/agent/permissions.ts > isProtectedPath` | Rutas protegidas (`.git/`, `.env`, `package.json`…) SIEMPRE preguntan |
| `src/lib/workspace/naming.ts` | Reglas de nombres Windows + claves canónicas de ruta (`samePath`) |
| `src/lib/i18n.ts` | Diccionarios EN/ES/pt-BR (claves tipadas) |

**Backend Rust (`src-tauri/`):**

| Módulo | Rol |
|---|---|
| `commands.rs` | FS contenido (read/write/delete/search con `ensure_in_workspace`), watcher, sesión, Time Travel |
| `commands_ai.rs` | Gateway multi-proveedor (18 + personalizado): streaming por canal IPC, métricas reales |
| `commands_packages.rs` | Catálogo firmado (minisign), instalación blindada de zips (sha256, zip-slip, ADS, ratios) |
| `feedback.rs` | Recomendaciones → Discord (webhook embebido en compilación via `build.rs`) |
| `secrets.rs` | Keychain del SO (keyring crate) |
| `web.rs` | `web_search`/`fetch_url` con allowlist, bloqueo de redes privadas y tainting |
| `pty.rs` | Terminal integrada (ConPTY) |

**Regla de seguridad transversal:** la contención de rutas vive en el BACKEND
(`ensure_in_workspace` + canonicalize); el frontend no es de confianza.

---

## 3. Sistema de paquetes (v0.6.x → pkgs-v1.0.2)

- Catálogo `Packages-downloadable/packages/index.json` **firmado con Minisign** (clave
  pública embebida en `commands_packages.rs`; la privada vive fuera del repo, en
  `%USERPROFILE%\.aether-keys\`). **Rotación en pkgs-v1.0.2**: la clave original se
  perdió con el equipo anterior — par regenerado en local; sin impacto en usuarios
  porque la URL del catálogo vive fija en cada binario (las apps 0.7.x siguen con
  pkgs-v1.0.1 + clave vieja; la nueva clave viaja con la URL nueva en la próxima app).
- El builder es `scripts/build-packages.mjs`: genera los zips con `LICENSE` + `NOTICE.md`
  en su raíz y el `index.json` firmado (tag `pkgs-v*`, PRERELEASE — no pisa `releases/latest`).
- **13 paquetes** (v1.0.2): ECC Suite (13 agentes con edición mediada + 311 skills),
  Office Skills (Anthropic, Apache 2.0), PDF Coding (Anthropic), 6 de skills de
  animación/UX y 4 originales de Aether (Testing, DevOps, A11y & Perf y Aether Agents
  con /docs, /refactor, /test-writer y /commit).
- Actualización 1-clic: comparación SemVer en la tarjeta + `packages_install` (reemplazo
  limpio con sha256/firma/minAppVersion verificados).
- Formato: solo `.md` + `package.json` + `LICENSE` + `NOTICE.md`; frontmatter
  `name/description` (índice BM25) para skills (con `origin: ecc|aether`);
  `name/emoji/slash/description/category` para agentes.
- Fuentes: `Packages-downloadable/sources/` (gitignored, salvo `aether-originals/`
  que es first-party y se versiona).

---

## 4. Permisos y seguridad del agente (v0.6.x)

- **Escritura** (`write`): preguntar siempre / permitir por workspace.
- **Ejecución** (`execute`): `ask` / `safe` (allowlist mínima: git de lectura, pwd…).
- **Paquetes** (`packages`): edición de subagentes — `ask` / `allow` (auto-aprueba SOLO
  `write_file` no protegido).
- Tarjetas de aprobación en el chat: **Aceptar todo** / **Cancelar edición** para
  subagentes; el **borrado pide confirmación manual SIEMPRE**; tainting web suspende
  auto-aprobaciones; `ask_user` bloquea el bucle con stepper multi-pregunta.
- Time Travel: checkpoint automático antes de cada escritura/borrado con rollback por turnos.

---

## 5. Tests y release

- **Rust:** `cargo test` (111 tests en `src-tauri`) — contención, zips, firma, catálogo real.
- **Node:** `scripts/test-*.mjs` (26 suites) — permisos, i18n-parity, packages-ui,
  agent-custom-safe, name-validation, orphan-tabs, semver, ask-user, subagent-coverage…
- **Batería de release:** `cargo test` + 26 suites + i18n-parity ×3 + `oxlint` +
  `npm run build`, todo en verde y sin warnings.
- **Release:** tag `v*` → `.github/workflows/release.yml` (tauri-action, draft; NSIS +
  MSI + portable + `latest.json` firmado). Tag `pkgs-v*` → assets del catálogo (prerelease).
- **Instaladores locales de prueba:** `scripts/build-installer.ps1` (NSIS + Inno Setup +
  portable en `installer-dist/`, gitignored).

---

## 6. Convenciones

- Commits atómicos por fase/bloque, en ramas `feat/<versión>` o `fix/<versión>`;
  merge `--no-ff` a `main` y tag anotado `v<versión>`.
- Cambios de UI en 3 idiomas SIEMPRE (el test de paridad rompe el build si falta una clave).
- Los archivos firmados (`index.json`, `index.json.minisig`) van con `-text` en
  `.gitattributes`: un CRLF rompe la firma.
- Changelog en `CHANGELOG.md`; plan de futuro en `docs/ROADMAP.md`.
