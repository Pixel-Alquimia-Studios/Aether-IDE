# Packages-downloadable

Paquetes de skills/subagentes instalables desde **Ajustes → Paquetes** (v0.5.0).

## Estructura

| Carpeta / archivo | Contenido | ¿Se sube a GitHub? |
|---|---|---|
| `packages/*.zip` | Los paquetes construidos (13 desde pkgs-v1.0.2) | **SÍ** |
| `packages/index.json` | Catálogo: id, versión, **sha256** y URL de descarga por paquete | **SÍ** |
| `packages/index.json.minisig` | **Firma minisign** del catálogo (verificada por la app antes de listar) | **SÍ** |
| `conversion-report.md` | Paquetes incluidos/excluidos y por qué | **SÍ** |
| `sources/aether-originals/` | Fuentes ORIGINALES de Aether (skills propias + agentes) | **SÍ** (first-party, ver `.gitignore`) |
| `sources/` (resto) | Snapshots de TERCEROS (ECC-main, anthropic-office-skills…) | **NO** (`.gitignore`, re-descargables) |

## Regenerar los paquetes

```bash
node scripts/build-packages.mjs
```

Corre en LOCAL (donde viven `_sources/` y la clave de firma). El firmador es
`scripts/packages-signer/` (crate `minisign`, proyecto cargo aparte — no forma
parte del binario de la app).

### Claves minisign (par EXCLUSIVO de paquetes — no es el del actualizador)

- Generación: `cargo run --release --manifest-path scripts/packages-signer/Cargo.toml -- keygen --pub <ruta.pub> --sec <ruta.key>`
  (el builder busca la pública en `<sec>` con `.key` → `.pub`: usa
  `packages.key` + `packages.pub` en `%USERPROFILE%\.aether-keys\`)
- La **privada** (cifrada) vive FUERA del repo y fuera de CI; su contraseña
  aleatoria se guarda en `<sec>.password` (fuera del repo) y se imprime UNA
  vez al generarla — guárdala también en tu gestor de contraseñas.
- La **pública** va embebida en `src-tauri/src/commands_packages.rs`
  (`PACKAGES_PUBKEY`): la app verifica el catálogo con ella ANTES de listar o
  instalar nada. Resolución de contraseña al firmar: env
  `PACKAGES_KEY_PASSWORD` > archivo `<sec>.password`.

> **ROTACIÓN pkgs-v1.0.2**: la clave original de pkgs-v1.0.0/v1.0.1 se firmó
> en otro equipo que ya no está disponible — se generó un par nuevo en
> `%USERPROFILE%\.aether-keys\`. NO rompe a los usuarios existentes: la URL
> del catálogo vive hardcodeada en CADA binario, así que las apps 0.7.x
> siguen verificando `pkgs-v1.0.1` con la clave vieja embebida. La clave
> nueva + la URL `pkgs-v1.0.2` llegan JUNTOS en la siguiente actualización
> de la app. Si cambias de máquina: copia `packages.key` + `packages.pub` +
> `packages.key.password` (o genera par nuevo y rota de nuevo).

## Publicar el Release de paquetes (PRERELEASE — crítico)

1. Crea el release con el tag `pkgs-v1.0.2` **marcado como PRERELEASE** y
   sube TODOS los zips de `packages/` + `index.json` + `index.json.minisig`
   (con `gh`:
   `gh release create pkgs-v1.0.2 --prerelease --title "Paquetes v1.0.2" --notes "Catálogo de paquetes (13) — nueva clave de firma, ver README" Packages-downloadable/packages/*.zip Packages-downloadable/packages/index.json Packages-downloadable/packages/index.json.minisig`).
   En la web: "Set as the latest release" **DESMARCADO**.
2. Por qué: `releases/latest` solo apunta a releases que NO son prerelease —
   si el de paquetes fuera "latest", el endpoint
   `releases/latest/download/latest.json` del ACTUALIZADOR daría 404 y se
   rompería el botón de actualización de todos los usuarios.
3. El tag `pkgs-v*` NO dispara el workflow de la app (el trigger es `v*` —
   "pkgs-v1.0.2" empieza por "p"). Verificar: no aparece ningún run nuevo en
   la pestaña Actions.
4. **Verificación triple tras publicar**:
   - `gh release view pkgs-v1.0.2 --json isPrerelease` → `true`
   - `curl -sI https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/latest` →
     redirige al release de la APP (no al de paquetes)
   - En la app instalada: Ajustes → Acerca de → Comprobar actualizaciones →
     sigue respondiendo correctamente
5. **Orden con la app**: el release `pkgs-v1.0.2` debe existir ANTES de
   publicar la app que apunta a él (la URL ya está actualizada en
   `commands_packages.rs` para la próxima versión).

## Origen del contenido: Everything Claude Code (ECC)

El paquete `ecc:ecc-suite` se convierte desde
**[Everything Claude Code (ECC)](https://github.com/affaan-m/ECC)** de
**Affaan Mustafa** (*“the agent harness operating system”*, v2.2.3, **MIT**).

- **11 subagentes de solo lectura** + **311 skills** convertidos al formato
  universal de Aether por `scripts/build-packages.mjs`; el detalle de qué
  entró y qué quedó fuera (y por qué) está en
  [`conversion-report.md`](conversion-report.md).
- Los agentes convertidos heredan SIEMPRE las reglas de solo lectura de
  Aether — ningún contenido de ECC puede escribir archivos.
- **Agradecimiento:** este paquete existe gracias al trabajo de la comunidad
  ECC; los prompts y checklists son suyos, adaptados mecánicamente. La
  licencia y el aviso legal completo están en
  [`../THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

## Reglas de seguridad del catálogo

- La app SOLO instala tras: descargar `index.json` + su firma, **verificar la
  firma minisign** con la clave pública embebida, y verificar el **sha256**
  del zip descargado.
- `packages_install` recibe SOLO el `id` (`ecc:<nombre>`); la URL jamás viaja
  desde el frontend.
- El zip se valida antes de extraer: ≤32 MB descomprimido, ≤500 archivos,
  ratio ≤100×, sin symlinks, sin `..`/absolutas, sin `:` (ADS), nombres
  reservados de Windows, solo `.md` + `package.json`, y las carpetas raíz
  cerradas (`package.json`, `agents/`, `skills/`).
- Los built-ins (BugBot, SecBot, AuditBot, UxBot) NO pueden ser sobrescritos:
  los ids sin prefijo `ecc:` están reservados al sistema.
