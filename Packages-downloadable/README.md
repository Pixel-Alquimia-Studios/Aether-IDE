# Packages-downloadable

Paquetes de skills/subagentes instalables desde **Ajustes → Paquetes** (v0.5.0).

## Estructura

| Carpeta | Contenido | ¿Se sube a GitHub? |
|---|---|---|
| `packages/` | Paquetes construidos (`.zip`) + `index.json` (catálogo con sha256, firmado con minisign) | **SÍ** — la app descarga de aquí (assets del release `pkgs-v*`, prerelease) |
| `_sources/` | Carpetas ORIGINALES de terceros (ECC-main, etc.) — solo las lee el conversor en local | **NO** (`.gitignore`) |

## Regenerar los paquetes

```bash
node scripts/build-packages.mjs
```

Corre en LOCAL (donde viven `_sources/` y la clave de firma de paquetes —
fuera del repo y fuera de los secretos de CI). El catálogo se firma con un
par minisign EXCLUSIVO de paquetes; la clave pública va embebida en Rust
(`commands_packages.rs`) para verificar el índice antes de instalar.

## Reglas de seguridad del catálogo

- El release de paquetes se publica como **PRERELEASE** (`pkgs-v*`) para no
  pisar `releases/latest` ni romper el `latest.json` del actualizador.
- `packages_install` recibe SOLO el `id` (`ecc:nombre`) y resuelve la URL
  desde el catálogo verificado — nunca una URL arbitraria.
