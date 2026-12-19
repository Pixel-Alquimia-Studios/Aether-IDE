# sources/ — fuentes de los paquetes

Carpeta GITIGNORED salvo la excepción de abajo (ver `.gitignore`).

| Carpeta | Origen | ¿En git? |
|---|---|---|
| `aether-originals/` | **Contenido ORIGINAL de Aether** (skills de testing/devops/a11y-perf + 4 agentes) — first-party | **SÍ** (no se puede re-descargar) |
| `anthropic-office-skills/` | Snapshot de https://github.com/anthropics/skills (docx/pptx/xlsx) | NO — re-descargable |
| `ECC-main/`, `pdf-coding/`, etc. | Snapshots de terceros usados por `scripts/build-packages.mjs` | NO — re-descargables |

Regenerar los zips + catálogo firmado:

```bash
node scripts/build-packages.mjs
```

La clave de firma vive en `%USERPROFILE%\.aether-keys\` (FUERA del repo).
