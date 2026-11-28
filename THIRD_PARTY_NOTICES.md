# Third-Party Notices

Este proyecto (Aether IDE) incluye contenido derivado de proyectos de terceros.
Sus licencias y atribuciones se detallan a continuación.

---

## ui-ux-pro-max (Next Level Builder)

- **Fuente:** https://github.com/nextlevelbldr/ui-ux-pro-max-skill
- **Licencia:** MIT (Copyright (c) 2024 Next Level Builder)
- **Uso:** port a TypeScript del motor de búsqueda BM25 (`src/lib/agent/designSearch.ts`)
  y los catálogos de datos UX empaquetados (`src/resources/ux/data/*.csv`): estilos,
  paletas de color, tipografías, guías UX/anti-patrones, tipos de gráficas, iconos y
  reglas de razonamiento de design systems (`ui-reasoning.csv`). El port recorta los
  dominios a 7 y sustituye difflib por Levenshtein simple.

MIT License

Copyright (c) 2024 Next Level Builder

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

---

## Everything Claude Code (ECC) — affaan-m

- **Fuente:** https://github.com/affaan-m/ECC — *“ECC · the agent harness
  operating system”* (Everything Claude Code), v2.2.3
- **Autor:** Affaan Mustafa ([@affaan-m](https://github.com/affaan-m))
- **Licencia:** MIT (Copyright (c) 2026 Affaan Mustafa — texto íntegro abajo)
- **Agradecimiento:** la comunidad ECC construyó y documentó a mano un
  catálogo enorme de subagentes de revisión y skills de ingeniería; sin ese
  trabajo ni sus prompts afinados, el ecosistema de paquetes de Aether no
  existiría. Gracias, Affaan y colaboradores de ECC. 🙏

**Dos usos distintos del material de ECC en Aether IDE:**

1. **Subagentes built-in de análisis** (compilan con la app): los prompts de
   BugBot `/qa`, SecBot `/security` y AuditBot `/audit` adaptan material de
   ECC — recortados al flujo de solo lectura, con reglas de evidencia,
   cobertura y formato de hallazgos propios de Aether. Ubicación:
   `src/resources/subagents/` (los archivos adaptados llevan comentario de
   atribución al inicio).

2. **Paquete descargable `ecc:ecc-suite`** (Paso 7, v0.5.0): el conversor
   `scripts/build-packages.mjs` transforma los agentes y skills ORIGINALES de
   ECC (`Packages-downloadable/_sources/ECC-main`, gitignored) a un paquete
   universal instalable desde Ajustes → Paquetes:
   - **11 subagentes** de solo lectura (los que NO requieren Write/Edit/Bash —
     sin equivalente read-only para Bash quedan fuera; reporte en
     `Packages-downloadable/conversion-report.md`).
   - **311 skills** servidas bajo demanda (`search_skills` / `read_skill`),
     sin coste para el system prompt.
   - Los agentes convertidos heredan SIEMPRE las reglas de solo lectura de
     Aether (`READ_ONLY_RULES` antepuestas + hard-deny de herramientas
     mutadoras): ningún contenido de terceros puede modificar archivos.
   - La conversión es mecánica y la atribución de cada agente/skill original
     se preserva en el reporte y en este aviso.

MIT License

Copyright (c) 2026 Affaan Mustafa

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
