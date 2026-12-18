<div align="center">

<img src="assets/brand/aether-ide-icon.svg" alt="Aether IDE" width="72" />

# Aether IDE

**Editor de código de escritorio con integración y gestión de APIs de IA**

React + TypeScript · Rust (Tauri v2) · Monaco Editor

[![Descargas](https://img.shields.io/badge/⬇_Descargas-v0.7.1-blue)](#-descargas) [![Licencia](https://img.shields.io/badge/Licencia-Apache_2.0-blue.svg)](LICENSE)

</div>

---

Aether IDE es un editor de código nativo (Windows, estilo VS Code) con un **gateway de IA multi-proveedor** integrado: chat conversacional, modo **agente con herramientas** que edita archivos reales de tu proyecto, autocompletado en línea y edición asistida con diff — todo ejecutándose localmente, con tus API keys guardadas en el **keychain del sistema operativo**.

## ✨ Características

### Editor
- **Monaco Editor** (el motor de VS Code) con modelos por archivo: cursor e historial undo/redo preservados por pestaña
- **Temas claro y oscuro de marca** (`aether-light` / `aether-dark`): selector en Ajustes → Apariencia que aplica en vivo a toda la interfaz
- **Preferencias de editor reales**: tamaño de fuente (11–20 px), word wrap, minimap y tab size — aplican al momento y persisten entre sesiones
- Detección automática de lenguaje (20+ lenguajes) y soporte **UTF-16 LE/BE + BOM** (preserva el encoding original al guardar)
- **Búsqueda y reemplazo global** (`Ctrl+Shift+F`): regex, case, palabra completa y reemplazo masivo con confirmación + checkpoint de Time Travel por archivo
- **LSP fase 1 (diagnósticos)**: errores y warnings en vivo con los servidores ya instalados en tu PATH (rust-analyzer, pyright, typescript-language-server, gopls) + panel de Problemas con salto a línea
- **Vista previa HTML aislada**: los archivos `.html` se renderizan en un iframe sandboxed sin acceso al sistema
- File Explorer con iconos por extensión, badges de estado Git, gutter diff y **drag & drop** interno y externo
- Barra de menú **Archivo**: New File, Open File/Folder, Save, Save As, **Auto Save**, Preferences, Exit
- Command Palette (`Ctrl+Shift+P`) con búsqueda difusa + quick open de archivos

### IA (gateway multi-proveedor)
- **18 proveedores** (13 + OpenRouter, Z.ai, Cerebras, Fireworks y Moonshot) más el proveedor personalizado: OpenAI, Anthropic (Claude), DeepSeek, Mistral, xAI (Grok), Groq, NVIDIA NIM, Together, Qwen, MiniMax, Google Gemini, Ollama y LM Studio (locales)
- **Chat con streaming** por canal IPC nativo, con selector de **nivel de razonamiento** (Low/Medium/High/Max) para modelos thinking
- **Bloques de razonamiento** colapsables (Chain of Thought de DeepSeek R1, Claude, o-series…)
- **Modo Agente con tool-calling**: `read_file`, `search_files`, `list_directory`, `write_file` y `execute_command` — con **confirmación del usuario** para acciones destructivas
- **Subagentes de análisis de solo lectura**: `/qa` (BugBot 🐛), `/security` (SecBot 🛡), `/audit` (AuditBot 📋) y `/ux` (UxBot 🎨, guía de diseño basada en el motor BM25 de ui-ux-pro-max) — reportan hallazgos con badges de severidad sin tocar tu código
- **Herramientas web**: `web_search` (Wikipedia, npm, PyPI) y `fetch_url` con allowlist de dominios y confirmación fuera de ella — bloqueo de redes privadas, revalidación por salto y **tainting**: si el turno consumió contenido web, las escrituras piden confirmación siempre
- **Reglas de proyecto**: `AGENTS.md` / `.aether/rules.md` se inyectan al system prompt del agente y subagentes
- **`get_diagnostics`**: el agente lee los errores del LSP y se autocorrige tras editar
- **Paquetes instalables** (Ajustes → 📦): catálogo firmado con minisign, verificación sha256, límites estrictos de zip y skills bajo demanda (`search_skills`/`read_skill`) que solo viajan al modelo si hay paquetes instalados — **8 paquetes**: ECC Suite v1.0.1 (13 agentes con edición mediada + 311 skills), PDF Coding (Anthropic, Apache 2.0) y 6 paquetes de skills de animación/UX; todos con LICENSE + NOTICE.md dentro del zip
- **Agent Time Travel**: checkpoints automáticos antes de cada escritura, **persistentes en SQLite** (sobreviven a reinicios, retención configurable); editar/eliminar un mensaje anterior **revierte los archivos** aplicados desde ese punto
- **Menciones `@`**: adjunta archivos (`@main.ts`), el archivo actual (`@current`) o la estructura del workspace (`@codebase`) al contexto del LLM
- **Inline completions** (ghost text) aceptables con Tab, con debounce inteligente
- **Edit with prompt** (`Ctrl+I`): diff editor inline sobre la selección con Aceptar/Rechazar
- Métricas por respuesta con **tokens reales** (y cacheados si el proveedor los reporta): `⚡ 1.4s · 320 tokens · 💰 80 cacheados`
- **API keys**: la key vive en el **keychain del SO** (nunca en archivos planos), se **valida contra el proveedor** al guardar (con botón *Reintentar*), badge con estado (configurada · …abcd / comprobando / rechazada / no verificable) y el hint de los **últimos 4 caracteres** (solo con keys de 12 o más) calculado en Rust — la key completa nunca llega a la interfaz ni se guarda en archivos, logs ni localStorage; solo se envía al proveedor que elijas, por HTTPS (el proveedor personalizado permite HTTP solo en localhost y redes locales)
- **Proveedor personalizado**: URL base OpenAI-compatible validada en Rust (HTTPS para hosts públicos; HTTP solo loopback/LAN/*.local), sin seguir redirecciones y con la key ligada a host:puerto
- Fetch dinámico de modelos con metadatos (contexto, modalidades y **nombre legible**), **filtro de búsqueda** en catálogos grandes (OpenRouter 300+) y retry con backoff exponencial ante errores transitorios (408/429/5xx/504/529)

### Permisos del agente
- **Escritura**: preguntar siempre (por defecto) o permitir por workspace — las rutas protegidas (`.git/`, `.github/`, `.vscode/`, `.env*`, `.husky/`, `.cargo/`, `.npmrc`, `.gitmodules`, `package.json`) **siempre piden confirmación**
- **Ejecución "safe"** de superficie mínima: solo `git` de lectura (status/diff/log/show/branch), `pwd`, `whoami`, `hostname`, `date` y `echo` — con rechazo de rutas protegidas incluso en la forma `rev:ruta` y los pathspec tras `--` (`git show HEAD:.env` pide confirmación)
- Fail-closed por diseño: el **HOME del usuario y las raíces de unidad nunca se auto-aprueban** (ni con permisos guardados de antes), y el backend contiene todas las rutas con `canonicalize`

### Herramientas de desarrollo
- **Integración Git completa**: staged/unstaged, stage/unstage individual y masivo, commit, push/pull
- **Terminal integrada** (`Ctrl+J`): PTY real (ConPTY en Windows) con **barra lateral para hasta 8 terminales**, shells detectadas (pwsh/PowerShell/cmd/Git Bash/WSL) y reinicio de sesiones muertas
- **Pantalla de carga sin flash blanco**: ventana oculta hasta que hay UI pintada, con placeholder de marca
- Persistencia completa: workspace, pestañas, layout, modelos obtenidos y **sesiones de chat/agentes** sobreviven a recargas y reinicios
- **Panel Plan / Agente** con timeline unificado: la conversación y los pasos del agente permanecen visibles al alternar de modo
- Los **chats son por carpeta**: cada workspace tiene su propio historial de conversaciones y sesiones de agente
- **Identidad de marca propia**: logo Aether (gradiente violeta), iconos de app e instalador regenerados desde SVG

## ⬇ Descargas

> Los instaladores son *self-contained* (no requieren instalación previa de nada) e incluyen toda la app empaquetada localmente.

### v0.7.1 *(actual)*

> 🚀 Los releases se publican automáticamente con GitHub Actions ([GitHub Releases](https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/latest)) y se espejan en `downloads/` del repo por si acaso.

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.7.1-x64-portable.exe](downloads/0.7.1/aether-ide-0.7.1-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 15,07 MB |
| [Aether.IDE_0.7.1_x64-setup.exe](downloads/0.7.1/Aether.IDE_0.7.1_x64-setup.exe) | Instalador NSIS (Windows x64) | 6,84 MB |
| [Aether.IDE_0.7.1_x64_en-US.msi](downloads/0.7.1/Aether.IDE_0.7.1_x64_en-US.msi) | Instalador MSI (Windows x64) | 8,63 MB |

> ⬆ Los usuarios de v0.3.0+ reciben esta actualización automáticamente (botón **⬆ Actualizar**).

### v0.7.0 — "El IDE se vuelve IDE"

> 🚀 Los releases se publican automáticamente con GitHub Actions ([GitHub Releases](https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/latest)) y se espejan en `downloads/` del repo por si acaso.

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.7.0-x64-portable.exe](downloads/0.7.0/aether-ide-0.7.0-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 15,06 MB |
| [Aether.IDE_0.7.0_x64-setup.exe](downloads/0.7.0/Aether.IDE_0.7.0_x64-setup.exe) | Instalador NSIS (Windows x64) | 6,84 MB |
| [Aether.IDE_0.7.0_x64_en-US.msi](downloads/0.7.0/Aether.IDE_0.7.0_x64_en-US.msi) | Instalador MSI (Windows x64) | 8,63 MB |

> ⬆ Los usuarios de v0.3.0+ reciben esta actualización automáticamente (botón **⬆ Actualizar**).

### v0.6.1

> 🚀 Los releases se publican automáticamente con GitHub Actions ([GitHub Releases](https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/latest)) y se espejan en `downloads/` del repo por si acaso.

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.6.1-x64-portable.exe](downloads/0.6.1/aether-ide-0.6.1-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 12,56 MB |
| [aether-ide-0.6.1-x64-setup.exe](downloads/0.6.1/aether-ide-0.6.1-x64-setup.exe) | Instalador NSIS (Windows x64) | 5,98 MB |
| [aether-ide-0.6.1-x64.msi](downloads/0.6.1/aether-ide-0.6.1-x64.msi) | Instalador MSI (Windows x64) | 7,79 MB |

> ⬆ Los usuarios de v0.3.0+ reciben esta actualización automáticamente (botón **⬆ Actualizar**).

### v0.6.0

> 🚀 Los releases se publican automáticamente con GitHub Actions ([GitHub Releases](https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/latest)) y se espejan en `downloads/` del repo por si acaso.

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.6.0-x64-portable.exe](downloads/0.6.0/aether-ide-0.6.0-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 12,55 MB |
| [aether-ide-0.6.0-x64-setup.exe](downloads/0.6.0/aether-ide-0.6.0-x64-setup.exe) | Instalador NSIS (Windows x64) | 5,98 MB |
| [aether-ide-0.6.0-x64.msi](downloads/0.6.0/aether-ide-0.6.0-x64.msi) | Instalador MSI (Windows x64) | 7,51 MB |

> ⬆ Los usuarios de v0.3.0+ reciben esta actualización automáticamente (botón **⬆ Actualizar**).

### v0.5.2

> 🚀 Los releases se publican automáticamente con GitHub Actions ([GitHub Releases](https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/latest)) y se espejan en `downloads/` del repo por si acaso.

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.5.2-x64-portable.exe](downloads/0.5.2/aether-ide-0.5.2-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 12,52 MB |
| [aether-ide-0.5.2-x64-setup.exe](downloads/0.5.2/aether-ide-0.5.2-x64-setup.exe) | Instalador NSIS (Windows x64) | 5,97 MB |
| [aether-ide-0.5.2-x64.msi](downloads/0.5.2/aether-ide-0.5.2-x64.msi) | Instalador MSI (Windows x64) | 7,50 MB |

> ⬆ Los usuarios de v0.3.0+ reciben esta actualización automáticamente (botón **⬆ Actualizar**).

### v0.5.1

> 🚀 Los releases se publican automáticamente con GitHub Actions ([GitHub Releases](https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/latest)) y se espejan en `downloads/` del repo por si acaso.

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.5.1-x64-portable.exe](downloads/0.5.1/aether-ide-0.5.1-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 12,06 MB |
| [aether-ide-0.5.1-x64-setup.exe](downloads/0.5.1/aether-ide-0.5.1-x64-setup.exe) | Instalador NSIS (Windows x64) | 5,82 MB |
| [aether-ide-0.5.1-x64.msi](downloads/0.5.1/aether-ide-0.5.1-x64.msi) | Instalador MSI (Windows x64) | 7,31 MB |

> ⬆ Los usuarios de v0.3.0+ reciben esta actualización automáticamente (botón **⬆ Actualizar**).

### v0.5.0

> 🚀 Los releases se publican automáticamente con GitHub Actions ([GitHub Releases](https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/latest)) y se espejan en `downloads/` del repo por si acaso.

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.5.0-x64-portable.exe](downloads/0.5.0/aether-ide-0.5.0-x64-portable.exe) | **Portable** - ejecutable suelto, sin instalación (Windows x64) | 12,36 MB |
| [aether-ide-0.5.0-x64-setup.exe](downloads/0.5.0/aether-ide-0.5.0-x64-setup.exe) | Instalador NSIS (Windows x64) | 5,91 MB |
| [aether-ide-0.5.0-x64.msi](downloads/0.5.0/aether-ide-0.5.0-x64.msi) | Instalador MSI (Windows x64) | 7,43 MB |
| [ecc-suite.zip](Packages-downloadable/packages/ecc-suite.zip) | **Paquete** — ECC Suite v1.0.0 (instalable desde Ajustes → Paquetes) | 1,22 MB |

> ⬆ Los usuarios de v0.3.0+ reciben esta actualización automáticamente (botón **⬆ Actualizar**).

### v0.4.1

> 🚀 Los releases se publican automáticamente con GitHub Actions ([GitHub Releases](https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/latest)) y se espejan en `downloads/` del repo por si acaso.

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.4.1-x64-portable.exe](downloads/0.4.1/aether-ide-0.4.1-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 12,06 MB |
| [aether-ide-0.4.1-x64-setup.exe](downloads/0.4.1/aether-ide-0.4.1-x64-setup.exe) | Instalador NSIS (Windows x64) | 5,82 MB |
| [aether-ide-0.4.1-x64.msi](downloads/0.4.1/aether-ide-0.4.1-x64.msi) | Instalador MSI (Windows x64) | 7,31 MB |

> ⬆ Los usuarios de v0.3.0+ reciben esta actualización automáticamente (botón **⬆ Actualizar**).

### v0.4.0

> 🚀 Los releases se publican automáticamente con GitHub Actions ([GitHub Releases](https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/latest)) y se espejan en `downloads/` del repo por si acaso.

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.4.0-x64-portable.exe](downloads/0.4.0/aether-ide-0.4.0-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 12,04 MB |
| [aether-ide-0.4.0-x64-setup.exe](downloads/0.4.0/aether-ide-0.4.0-x64-setup.exe) | Instalador NSIS (Windows x64) | 5,81 MB |
| [aether-ide-0.4.0-x64.msi](downloads/0.4.0/aether-ide-0.4.0-x64.msi) | Instalador MSI (Windows x64) | 7,30 MB |

> ⬆ Los usuarios de v0.3.0+ reciben esta actualización automáticamente (botón **⬆ Actualizar**).

### v0.3.1

> 🚀 Los releases se publican automáticamente con GitHub Actions ([GitHub Releases](https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/latest)) y se espejan en `downloads/` del repo por si acaso.

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.3.1-x64-portable.exe](downloads/0.3.1/aether-ide-0.3.1-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 11,8 MB |
| [aether-ide-0.3.1-x64-setup.exe](downloads/0.3.1/aether-ide-0.3.1-x64-setup.exe) | Instalador NSIS (Windows x64) | 5,64 MB |
| [aether-ide-0.3.1-x64.msi](downloads/0.3.1/aether-ide-0.3.1-x64.msi) | Instalador MSI (Windows x64) | 6,66 MB |

> ⬆ Los usuarios de v0.3.0+ reciben esta actualización automáticamente (botón **⬆ Actualizar**).

### v0.3.0

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.3.0-x64-portable.exe](downloads/0.3.0/aether-ide-0.3.0-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 11,72 MB |
| [aether-ide-0.3.0-x64-setup.exe](downloads/0.3.0/aether-ide-0.3.0-x64-setup.exe) | Instalador NSIS (Windows x64) | 5,62 MB |
| [aether-ide-0.3.0-x64.msi](downloads/0.3.0/aether-ide-0.3.0-x64.msi) | Instalador MSI (Windows x64) | 6,63 MB |

> 🚀 Los releases se publican automáticamente con GitHub Actions ([GitHub Releases](https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/latest)) y se espejan en `downloads/` del repo por si acaso.

### v0.2.2

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.2.2-x64-portable.exe](downloads/0.2.2/aether-ide-0.2.2-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 11,7 MB |
| [aether-ide-0.2.2-x64-setup.exe](downloads/0.2.2/aether-ide-0.2.2-x64-setup.exe) | Instalador NSIS (Windows x64) | 5,61 MB |
| [aether-ide-0.2.2-x64.msi](downloads/0.2.2/aether-ide-0.2.2-x64.msi) | Instalador MSI (Windows x64) | 6,63 MB |

> ⬆ Los usuarios de v0.2.1+ recibirán esta actualización automáticamente (botón **⬆ Actualizar** en la esquina superior derecha).

### v0.2.1

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.2.1-x64-portable.exe](downloads/0.2.1/aether-ide-0.2.1-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 11,7 MB |
| [aether-ide-0.2.1-x64-setup.exe](downloads/0.2.1/aether-ide-0.2.1-x64-setup.exe) | Instalador NSIS (Windows x64) | 5,62 MB |
| [aether-ide-0.2.1-x64.msi](downloads/0.2.1/aether-ide-0.2.1-x64.msi) | Instalador MSI (Windows x64) | 6,62 MB |

### v0.2.0

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.2.0-x64-portable.exe](downloads/0.2.0/aether-ide-0.2.0-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 11,7 MB |
| [aether-ide-0.2.0-x64-setup.exe](downloads/0.2.0/aether-ide-0.2.0-x64-setup.exe) | Instalador NSIS (Windows x64) | 5,61 MB |
| [aether-ide-0.2.0-x64.msi](downloads/0.2.0/aether-ide-0.2.0-x64.msi) | Instalador MSI (Windows x64) | 6,61 MB |

### v0.1.4

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.1.4-x64-portable.exe](downloads/0.1.4/aether-ide-0.1.4-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 9,93 MB |
| [aether-ide-0.1.4-x64-setup.exe](downloads/0.1.4/aether-ide-0.1.4-x64-setup.exe) | Instalador NSIS (Windows x64) | 4,97 MB |
| [aether-ide-0.1.4-x64.msi](downloads/0.1.4/aether-ide-0.1.4-x64.msi) | Instalador MSI (Windows x64) | 5,79 MB |

### v0.1.3

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.1.3-x64-portable.exe](downloads/0.1.3/aether-ide-0.1.3-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 9,91 MB |
| [aether-ide-0.1.3-x64-setup.exe](downloads/0.1.3/aether-ide-0.1.3-x64-setup.exe) | Instalador NSIS (Windows x64) | 4,96 MB |
| [aether-ide-0.1.3-x64.msi](downloads/0.1.3/aether-ide-0.1.3-x64.msi) | Instalador MSI (Windows x64) | 5,78 MB |

### v0.1.2

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.1.2-x64-portable.exe](downloads/0.1.2/aether-ide-0.1.2-x64-portable.exe) | **Portable** — ejecutable suelto, sin instalación (Windows x64) | 9,86 MB |
| [aether-ide-0.1.2-x64-setup.exe](downloads/0.1.2/aether-ide-0.1.2-x64-setup.exe) | Instalador NSIS (Windows x64) | 4,91 MB |
| [aether-ide-0.1.2-x64.msi](downloads/0.1.2/aether-ide-0.1.2-x64.msi) | Instalador MSI (Windows x64) | 5,73 MB |

### v0.1.0

| Archivo | Tipo | Tamaño |
|---|---|---|
| [aether-ide-0.1.0-x64-setup.exe](downloads/0.1.0/aether-ide-0.1.0-x64-setup.exe) | Instalador NSIS (Windows x64) | 4,89 MB |
| [aether-ide-0.1.0-x64.msi](downloads/0.1.0/aether-ide-0.1.0-x64.msi) | Instalador MSI (Windows x64) | 5,71 MB |

> ℹ️ El ejecutable **portable** de esta versión no está disponible — los portables existen a partir de **v0.1.2**.

## 📜 Historial de versiones

El historial completo de cambios por versión está en [CHANGELOG.md](CHANGELOG.md).
