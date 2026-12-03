# Paquetes de Aether IDE — catálogo `pkgs-v1.0.1`

Catálogo firmado con Minisign con **8 paquetes universales**. Cada `.zip` incluye `LICENSE` + `NOTICE.md` en su raíz (atribución, origen y modificaciones) y se ancla con `sha256` en `index.json` (el índice completo está firmado en `index.json.minisig`).

> **Prerelease**: este release aloja los assets del catálogo — no aparece en `releases/latest` ni afecta al actualizador de la app.

## Paquetes

| Paquete | Versión | Contenido | Licencia |
|---|---|---|---|
| `ecc:ecc-suite` | 1.0.1 | 13 subagentes (con edición mediada por el usuario) + 311 skills de la comunidad ECC | LICENSE upstream (incluido) |
| `ecc:animate-css-skill` | 1.0.0 | Skill de animate.css (bundled v4.1.1, incluido inline) | MIT (skill) · Hippocratic (animate.css) |
| `ecc:animejs-skills` | 1.0.0 | Skill de Anime.js + 2 referencias (API, ejemplos) | MIT (declarada en README upstream) |
| `ecc:gsap-skills` | 1.0.0 | 8 skills de GSAP (core, ScrollTrigger, timeline, plugins, React…) | MIT (incluido) |
| `ecc:impeccable` | 1.0.0 | Skill de UI engineering (instancia canónica) | Apache 2.0 (incluido) |
| `ecc:ui-ux-pro-max-skill` | 1.0.0 | 7 skills de diseño de producto | MIT (incluido) |
| `ecc:web-animation-skills` | 1.0.0 | 9 skills de animación web | MIT (incluido) |
| `ecc:pdf-coding` | 1.0.0 | Skill oficial de Anthropic para procesar PDFs (+ formularios y referencia avanzada) | Apache 2.0 (incluido) |

## Instalación

Desde la app: **Ajustes → 📦 Paquetes → Descargar**. La app verifica la firma del catálogo (clave pública embebida) y el sha256 de cada zip antes de instalar.

## Verificación manual

```bash
# 1. Verificar la firma del catálogo con la clave pública de Aether
packages-signer verify --pub packages.key.pub --data index.json --sig index.json.minisig

# 2. Verificar el sha256 de un zip contra index.json
shasum -a 256 ecc-suite.zip
```

---

Empaquetado por Aether IDE v0.6.0 · Fuentes de terceros respetando sus licencias — detalle completo en el `NOTICE.md` dentro de cada zip y en [`Packages-downloadable/conversion-report.md`](https://github.com/Pixel-Alquimia-Studios/Aether-IDE/blob/main/Packages-downloadable/conversion-report.md).
