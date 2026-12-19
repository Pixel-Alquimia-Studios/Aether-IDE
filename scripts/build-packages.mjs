// Constructor de paquetes universales de Aether IDE (v0.6.0, Fase 5)
// Ejecución: node scripts/build-packages.mjs
//
// Lee las fuentes ORIGINALES (gitignored, Packages-downloadable/sources/)
// y produce EN Packages-downloadable/packages/:
//   <slug>.zip              (un paquete por entrada, con LICENSE + NOTICE.md)
//   index.json              (catálogo con sha256 de todos)
//   index.json.minisig      (firma minisign del catálogo)
//   ../conversion-report.md (trazabilidad de la conversión)
//
// CUMPLIMIENTO DE LICENCIAS (Fase 5): TODOS los zips llevan LICENSE
// (texto del upstream si existe; si no, aviso que remite a NOTICE.md) y
// NOTICE.md con atribución, origen y modificaciones en la RAÍZ del zip.
// El validador de commands_packages.rs los acepta desde v0.6.0.
//
// SUBAGENTES CON EDICIÓN (Fase 1 + ECC v1.0.1): los agentes que requieren
// Write/Edit SÍ entran ahora — la edición pasa por el sistema de permisos
// de la Fase 1 (tarjeta Aceptar todo/Cancelar edición o permiso 'packages';
// delete_file SIEMPRE manual). Se siguen EXCLUYENDO Bash/Task/WebFetch/
// WebSearch/mcp__* (sin equivalente seguro como subagente).
//
// La firma corre en LOCAL con la clave privada FUERA del repo (ver
// Packages-downloadable/README.md); el firmador es scripts/packages-signer/.

import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const require = createRequire(import.meta.url)
const { zipSync, strToU8 } = require('fflate')

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(SCRIPT_DIR, '..')

const VERSION_TAG = '1.0.2'
const TAG = `pkgs-v${VERSION_TAG}`
const REPO_SLUG = 'Pixel-Alquimia-Studios/Aether-IDE'
const RELEASE_URL_BASE = `https://github.com/${REPO_SLUG}/releases/download/${TAG}`
const OUT_DIR = path.join(REPO, 'Packages-downloadable', 'packages')
// Fuentes: sources/ (v0.6.0) con fallback a _sources/ (v0.5.0)
const SOURCES_CANDIDATES = [
  path.join(REPO, 'Packages-downloadable', 'sources'),
  path.join(REPO, 'Packages-downloadable', '_sources'),
]
const SOURCES_DIR = SOURCES_CANDIDATES.find((p) => fs.existsSync(p))
if (!SOURCES_DIR) {
  console.error('No encontré las fuentes. Copia los repos en Packages-downloadable/sources/')
  process.exit(1)
}
const src = (...p) => path.join(SOURCES_DIR, ...p)

// Clave privada del catálogo (FUERA del repo); el password se resuelve
// automáticamente desde <clave>.password o env PACKAGES_KEY_PASSWORD
const KEYSEC =
  process.env.PACKAGES_SIGNING_KEY ??
  path.join(process.env.USERPROFILE ?? '', '.aether-keys', 'packages.key')
const SIGNER = path.join(REPO, 'scripts', 'packages-signer')

const BUILT_BY = `Empaquetado por Aether IDE v0.6.0 (Packages-downloadable). El catálogo se firma con Minisign y la integridad de cada zip se ancla con sha256 en index.json.`

// ---------- helpers de skills ----------

function parseFrontmatter(raw) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw)
  if (!match) return null
  const [, header, body] = match
  const name = /^name:\s*"?(.+?)"?\s*$/m.exec(header)?.[1]?.trim()
  const description = /^description:\s*"?(.+?)"?\s*$/m.exec(header)?.[1]?.trim()
  const tools = /^tools:\s*(.+)$/m.exec(header)?.[1]?.trim()
  return { name, description, tools, body: body.trim() }
}

/** Normaliza un skill al formato universal de Aether: frontmatter
 *  name/description SIEMPRE presente (el índice BM25 lo exige).
 *  `origin` marca la procedencia ('ecc' para conversiones de terceros,
 *  'aether' para contenido original) */
function toSkillFile(skillPath, fallbackName, fallbackDescription, origin = 'ecc') {
  const raw = fs.readFileSync(skillPath, 'utf8')
  const fm = parseFrontmatter(raw)
  const name = (fm?.name ?? fallbackName).replace(/"/g, "'").slice(0, 100)
  const description = (fm?.description ?? fallbackDescription ?? '')
    .replace(/"/g, "'")
    .slice(0, 300)
  const body = fm ? fm.body : raw.trim()
  const frontmatter = [
    '---',
    `name: "${name}"`,
    `description: "${description}"`,
    `origin: "${origin}"`,
    '---',
  ].join('\n')
  return { name, description, content: `${frontmatter}\n\n${body}\n` }
}

function slugify(name) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return slug || 'skill'
}

function readIfExists(p) {
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null
}

/** NOTICE.md por paquete: atribución, origen, licencia y modificaciones */
function buildNotice(pkg, includedSummary, modifications) {
  return [
    `# NOTICE — ${pkg.name} v${pkg.version}`,
    '',
    `Este paquete de Aether IDE empaqueta contenido de TERCEROS para uso dentro del IDE.`,
    '',
    `## Origen`,
    `- Fuente: ${pkg.upstream}`,
    `- Contenido: ${includedSummary}`,
    `- Fecha de empaquetado: ${new Date().toISOString().slice(0, 10)}`,
    '',
    `## Licencia`,
    pkg.licenseNote,
    '',
    `## Modificaciones`,
    modifications,
    '',
    BUILT_BY,
    '',
  ].join('\n')
}

// ---------- definición de paquetes ----------

/** @type {Array<{slug:string,id:string,name:string,version:string,minAppVersion:string,description:string,upstream:string,licenseNote:string,files:Record<string,Uint8Array>,reportLines:string[]}>} */
const built = []

// ============================================================
// 1) ECC Suite v1.0.1 — agentes (ahora CON edición mediada) + skills
// ============================================================
{
  const ECC_DIR = src('ECC-main')
  if (!fs.existsSync(path.join(ECC_DIR, 'agents'))) {
    console.error(`No encontré ${ECC_DIR} con agents/ — revisa las fuentes.`)
    process.exit(1)
  }
  const VERSION = '1.0.1'

  const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'LS', 'TodoWrite'])
  // v0.6.0: la EDICIÓN ya está permitida en subagentes (siempre mediada por
  // el usuario — tarjeta Aceptar todo/Cancelar o permiso 'packages'; el
  // borrado jamás se auto-aprueba)
  const EDITING_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'NotebookRead'])
  const FORBIDDEN = new Set([
    'Bash', 'Task', 'WebFetch', 'WebSearch', 'KillBash', 'BashOutput', 'ExitPlanMode',
  ])

  function classifyTools(toolsField) {
    if (!toolsField || toolsField.trim() === '') {
      return {
        include: false,
        reason: 'sin lista de tools: heredaría el set completo de Claude (incluye Bash)',
      }
    }
    const tools = toolsField.split(',').map((t) => t.trim()).filter(Boolean)
    const forbidden = tools.filter((t) => FORBIDDEN.has(t) || t.startsWith('mcp__'))
    if (forbidden.length > 0) {
      return {
        include: false,
        reason: `requiere ${forbidden.join(', ')} — sin equivalente seguro como subagente`,
      }
    }
    const unknown = tools.filter((t) => !READ_TOOLS.has(t) && !EDITING_TOOLS.has(t))
    if (unknown.length > 0) {
      return { include: false, reason: `tools no reconocidas: ${unknown.join(', ')}` }
    }
    return { include: true, tools }
  }

  function slugifyAgent(name) {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'agente'
  }

  const CATEGORIES = [
    { name: 'seguridad', re: /security|vulnerab|harden|threat|pentest|cve|secret|auth/i },
    { name: 'arquitectura', re: /architect|planner|design-system|spec|migration/i },
    { name: 'ui-ux', re: /a11y|accessib|ui-|ux-|frontend|css|tailwind|design.*review|theme/i },
    { name: 'lenguajes', re: /(ts|typescript|react|vue|svelte|angular|go|golang|rust|java|kotlin|php|swift|flutter|dart|csharp|dotnet|python|ruby|rails|elixir|graphql|sql)/i },
    { name: 'calidad', re: /review|test|qa|debug|error|performance|optimiz/i },
    { name: 'devops', re: /build|deploy|devops|infra|kubernetes|docker|ci-|cloud|terraform|sre/i },
    { name: 'datos', re: /database|data-|schema|ml|ai-|prompt/i },
  ]
  function categorize(name, description) {
    const hay = `${name} ${description}`
    for (const c of CATEGORIES) if (c.re.test(hay)) return c.name
    return 'general'
  }

  const zipFiles = {}
  const included = []
  const excluded = []
  const agentFiles = fs.readdirSync(path.join(ECC_DIR, 'agents')).filter((f) => f.endsWith('.md'))

  for (const file of agentFiles) {
    const raw = fs.readFileSync(path.join(ECC_DIR, 'agents', file), 'utf8')
    const fm = parseFrontmatter(raw)
    const name = fm?.name ?? file.replace(/\.md$/, '')
    if (!fm) {
      excluded.push({ name, reason: 'sin frontmatter parseable' })
      continue
    }
    const verdict = classifyTools(fm.tools)
    if (!verdict.include) {
      excluded.push({ name, reason: verdict.reason })
      continue
    }
    const slug = slugifyAgent(name)
    if (included.some((a) => slugifyAgent(a.name) === slug)) {
      excluded.push({ name, reason: `slug duplicado (${slug})` })
      continue
    }
    const category = categorize(name, fm.description ?? '')
    const editing = verdict.tools.some((t) => EDITING_TOOLS.has(t))
    const frontmatter = [
      '---',
      `name: "${name}"`,
      `emoji: "🤖"`,
      `slash: "${slug}"`,
      `description: "${(fm.description ?? '').replace(/"/g, "'").slice(0, 300)}"`,
      `category: "${category}"`,
      '---',
    ].join('\n')
    zipFiles[`agents/${slug}.md`] = strToU8(`${frontmatter}\n\n${fm.body}\n`)
    included.push({ name, category, tools: verdict.tools.join(', '), editing })
  }

  // Skills: TODAS entran (lazy — no viajan al system prompt)
  let skillsCount = 0
  const skillsDir = path.join(ECC_DIR, 'skills')
  if (fs.existsSync(skillsDir)) {
    for (const dir of fs.readdirSync(skillsDir)) {
      const skillPath = path.join(skillsDir, dir, 'SKILL.md')
      if (!fs.existsSync(skillPath)) continue
      const skill = toSkillFile(skillPath, dir)
      zipFiles[`skills/${dir}.md`] = strToU8(skill.content)
      skillsCount++
    }
  }

  if (included.length === 0) {
    console.error('Ningún agente ECC pasó el filtro — revisa las fuentes.')
    process.exit(1)
  }

  const editingCount = included.filter((a) => a.editing).length
  const description = `Subagentes de análisis y edición mediada + skills de la comunidad ECC (${included.length} agentes, ${editingCount} con edición, ${skillsCount} skills). La edición pasa SIEMPRE por aprobación del usuario`
  const licenseText = readIfExists(path.join(ECC_DIR, 'LICENSE')) ?? ''
  const modifications =
    'Frontmatter normalizado al formato universal de Aether (name/emoji/slash/description/category). Contenido de los agentes y skills sin cambios. Los agentes con tools Write/Edit entran desde v1.0.1: su edición está mediada por el sistema de permisos de Aether (Fase 1) y el borrado exige confirmación manual.'

  const notice = buildNotice(
    {
      name: 'ECC Suite',
      version: VERSION,
      upstream: 'https://github.com/affaan-m/ECC',
      licenseNote:
        'Distribuido bajo la licencia del proyecto upstream: el archivo LICENSE de la raíz de este paquete está copiado LITERAL del repositorio upstream.',
    },
    `${included.length} agentes (${editingCount} con edición mediada) y ${skillsCount} skills de la comunidad ECC`,
    modifications,
  )

  built.push({
    slug: 'ecc-suite',
    id: 'ecc:ecc-suite',
    name: 'ECC Suite',
    version: VERSION,
    minAppVersion: '0.5.2',
    description,
    upstream: 'https://github.com/affaan-m/ECC',
    licenseNote:
      'Distribuido bajo la licencia del proyecto upstream: el archivo LICENSE de la raíz de este paquete está copiado LITERAL del repositorio upstream.',
    files: {
      ...zipFiles,
      ...(licenseText ? { LICENSE: strToU8(licenseText) } : {}),
      'NOTICE.md': strToU8(notice),
    },
    reportLines: [
      `**Agentes incluidos (${included.length}, ${editingCount} con edición mediada):**`,
      '',
      ...included.map((a) => `- ${a.name} (${a.category})${a.editing ? ' ✏️' : ''}`),
      '',
      `**Agentes EXCLUIDOS (${excluded.length}) — y por qué:**`,
      '',
      ...excluded.map((e) => `- ${e.name}: ${e.reason}`),
    ],
  })
}

// ============================================================
// 2..7) Paquetes de skills de animación/UX (+ pdf-coding si existe)
// ============================================================

/** @type {Array<{slug:string,name:string,version:string,description:string,upstream:string,license:{source:string|null,note:string},build:Function}>} */
const skillPackages = [
  {
    slug: 'animate-css-skill',
    name: 'Animate CSS Skill',
    version: '1.0.0',
    description:
      'Skill de la librería animate.css: clases de animación CSS listas para usar (bundled v4.1.1)',
    upstream:
      'Repositorio de la skill (fuente local animate-css-skill-main); librería base https://github.com/animate-css/animate.css',
    license: {
      source: null,
      note: 'La skill se declara MIT en su README ("MIT - see LICENSE"), aunque el archivo LICENSE no venía en la instantánea de la fuente. La librería animate.css v4.1.1 empaquetada está licenciada bajo la Hippocratic License (ver https://github.com/animate-css/animate.css/blob/main/LICENSE).',
    },
    build: () => {
      const dir = src('animate-css-skill-main', 'animate-css-skill')
      const skill = toSkillFile(path.join(dir, 'SKILL.md'), 'animate-css')
      // El asset CSS es el núcleo de la skill: se incluye INLINE (el formato
      // de paquete solo admite .md) — ver NOTICE
      const cssPath = path.join(dir, 'assets', 'animate.min.css')
      let content = skill.content
      let modifications = 'Frontmatter normalizado al formato universal de Aether.'
      if (fs.existsSync(cssPath)) {
        const css = fs.readFileSync(cssPath, 'utf8')
        content += `\n\n## Animate.css v4.1.1 (incluido inline)\n\n> NOTA: \`assets/animate.min.css\` se incluyó inline en este skill porque el formato de paquete solo admite archivos \`.md\`. Úsalo como contenido de referencia.\n\n\`\`\`css\n${css}\n\`\`\`\n`
        modifications +=
          ' El asset assets/animate.min.css (62 KB) se incluyó inline dentro del skill (el formato solo admite .md).'
      }
      return {
        files: { 'skills/animate-css.md': strToU8(content) },
        summary: '1 skill (con animate.min.css v4.1.1 inline)',
        modifications,
      }
    },
  },
  {
    slug: 'animejs-skills',
    name: 'Anime.js Skills',
    version: '1.0.0',
    description: 'Skill de Anime.js: guía de animación JS con API y ejemplos de referencia',
    upstream: 'Repositorio de la skill (fuente local animejs-skills-main)',
    license: {
      source: null,
      note: 'El README upstream declara licencia MIT ("## License — MIT"), aunque el archivo LICENSE no venía en la instantánea de la fuente.',
    },
    build: () => {
      const dir = src('animejs-skills-main')
      const files = {}
      const main = toSkillFile(path.join(dir, 'SKILL.md'), 'animejs')
      files['skills/animejs.md'] = strToU8(main.content)
      const refsDir = path.join(dir, 'references')
      const refFiles = []
      if (fs.existsSync(refsDir)) {
        for (const f of fs.readdirSync(refsDir).filter((f) => f.endsWith('.md'))) {
          const ref = toSkillFile(
            path.join(refsDir, f),
            `animejs-${slugify(f.replace(/\.md$/, ''))}`,
            `Referencia de Anime.js: ${f}`,
          )
          files[`skills/animejs-${slugify(f.replace(/\.md$/, ''))}.md`] = strToU8(ref.content)
          refFiles.push(f)
        }
      }
      return {
        files,
        summary: `1 skill principal + ${refFiles.length} referencias (${refFiles.join(', ')})`,
        modifications:
          'Frontmatter normalizado al formato universal de Aether; las referencias se indexan como skills independientes.',
      }
    },
  },
  {
    slug: 'gsap-skills',
    name: 'GSAP Skills',
    version: '1.0.0',
    description:
      '8 skills de GSAP: core, ScrollTrigger, timeline, plugins, React, rendimiento y frameworks',
    upstream: 'Repositorio de la skill (fuente local gsap-skills-main)',
    license: {
      source: 'gsap-skills-main/LICENSE',
      note: 'MIT License — texto completo incluido en LICENSE (copiado literal del upstream).',
    },
    build: () => {
      const dir = src('gsap-skills-main', 'skills')
      const files = {}
      const names = []
      for (const dirEntry of fs.readdirSync(dir)) {
        const skillPath = path.join(dir, dirEntry, 'SKILL.md')
        if (!fs.existsSync(skillPath)) continue
        const skill = toSkillFile(skillPath, dirEntry)
        files[`skills/${slugify(dirEntry)}.md`] = strToU8(skill.content)
        names.push(dirEntry)
      }
      return {
        files,
        summary: `${names.length} skills (${names.join(', ')})`,
        modifications: 'Frontmatter normalizado al formato universal de Aether; contenido sin cambios.',
      }
    },
  },
  {
    slug: 'impeccable',
    name: 'Impeccable',
    version: '1.0.0',
    description:
      'Skill de UI engineering: refinamiento visual y detalles de interfaz (evalúa, itera y pule estilos con criterio)',
    upstream: 'Repositorio de la skill (fuente local impeccable-main)',
    license: {
      source: 'impeccable-main/LICENSE',
      note: 'Apache License 2.0 — texto completo incluido en LICENSE (copiado literal del upstream), que también distribuye NOTICE.md.',
    },
    build: () => {
      const dir = src('impeccable-main', '.claude', 'skills', 'impeccable')
      const skill = toSkillFile(path.join(dir, 'SKILL.md'), 'impeccable')
      return {
        files: { 'skills/impeccable.md': strToU8(skill.content) },
        summary: '1 skill (instancia canónica .claude/skills/impeccable)',
        modifications:
          'Frontmatter normalizado al formato universal de Aether; contenido sin cambios. El repo incluye la misma skill en 20+ sabores de agente: se empaqueta UNA copia canónica.',
      }
    },
  },
  {
    slug: 'ui-ux-pro-max-skill',
    name: 'UI UX Pro Max Skill',
    version: '1.0.0',
    description:
      '7 skills de diseño de producto: UI styling, design system, brand, banner, slides y la skill maestra ui-ux-pro-max',
    upstream: 'Repositorio de la skill (fuente local ui-ux-pro-max-skill-main)',
    license: {
      source: 'ui-ux-pro-max-skill-main/ui-ux-pro-max-skill-main/LICENSE',
      note: 'MIT License — texto completo incluido en LICENSE (copiado literal del upstream).',
    },
    build: () => {
      const dir = src('ui-ux-pro-max-skill-main', 'ui-ux-pro-max-skill-main', '.claude', 'skills')
      const files = {}
      const names = []
      for (const dirEntry of fs.readdirSync(dir)) {
        const skillPath = path.join(dir, dirEntry, 'SKILL.md')
        if (!fs.existsSync(skillPath)) continue
        const skill = toSkillFile(skillPath, dirEntry)
        files[`skills/${slugify(dirEntry)}.md`] = strToU8(skill.content)
        names.push(dirEntry)
      }
      return {
        files,
        summary: `${names.length} skills (${names.join(', ')})`,
        modifications: 'Frontmatter normalizado al formato universal de Aether; contenido sin cambios.',
      }
    },
  },
  {
    slug: 'web-animation-skills',
    name: 'Web Animation Skills',
    version: '1.0.0',
    description:
      '9 skills de animación web: 60fps, accesibilidad, glassmorphism, GSAP web, Lottie, micro-interacciones, transiciones y SVG',
    upstream: 'Repositorio de la skill (fuente local web-animation-skills-main)',
    license: {
      source: 'web-animation-skills-main/LICENSE',
      note: 'MIT License — texto completo incluido en LICENSE (copiado literal del upstream).',
    },
    build: () => {
      const dir = src('web-animation-skills-main', 'skills')
      const files = {}
      const names = []
      for (const dirEntry of fs.readdirSync(dir)) {
        const skillPath = path.join(dir, dirEntry, 'SKILL.md')
        if (!fs.existsSync(skillPath)) continue
        const skill = toSkillFile(skillPath, dirEntry)
        files[`skills/${slugify(dirEntry)}.md`] = strToU8(skill.content)
        names.push(dirEntry)
      }
      return {
        files,
        summary: `${names.length} skills (${names.join(', ')})`,
        modifications:
          'Frontmatter normalizado al formato universal de Aether; contenido sin cambios. showcase.gif y showcase.html quedaron fuera (el formato solo admite .md).',
      }
    },
  },
  {
    slug: 'pdf-coding',
    name: 'PDF Coding',
    version: '1.0.0',
    description:
      'Skill oficial de Anthropic para procesar PDFs: leer, crear, combinar, dividir, rellenar formularios, OCR y más (solo la skill pdf)',
    upstream: 'https://github.com/anthropics/skills (fuente local pdf-coding, carpeta skills/pdf)',
    license: {
      source: 'pdf-coding/skills/pdf/LICENSE.txt',
      note: 'Apache License 2.0 — texto completo incluido en LICENSE (LICENSE.txt de la propia skill, copiado literal). Atribución adicional en NOTICE.md, que incorpora el THIRD_PARTY_NOTICES.md del upstream.',
    },
    /** El NOTICE de este paquete incorpora el THIRD_PARTY_NOTICES.md upstream */
    noticeExtra: () => {
      const tp = src('pdf-coding', 'THIRD_PARTY_NOTICES.md')
      return fs.existsSync(tp)
        ? `---\n\n# THIRD_PARTY_NOTICES (upstream, copiado literal)\n\n${fs.readFileSync(tp, 'utf8')}`
        : ''
    },
    build: () => {
      const dir = src('pdf-coding', 'skills', 'pdf')
      const files = {}
      const main = toSkillFile(path.join(dir, 'SKILL.md'), 'pdf')
      files['skills/pdf.md'] = strToU8(main.content)
      // Docs satélite de la misma skill (sin frontmatter upstream) → skills
      // indexables independientes
      for (const [file, suffix, desc] of [
        ['FORMS.md', 'pdf-forms', 'Rellenado de formularios PDF paso a paso (skill pdf de Anthropic)'],
        ['REFERENCE.md', 'pdf-reference', 'Referencia avanzada de procesamiento de PDF (skill pdf de Anthropic)'],
      ]) {
        const p = path.join(dir, file)
        if (fs.existsSync(p)) {
          const doc = toSkillFile(p, suffix, desc)
          files[`skills/${suffix}.md`] = strToU8(doc.content)
        }
      }
      return {
        files,
        summary:
          '1 skill principal (pdf) + 2 docs satélite (FORMS.md, REFERENCE.md) indexados como skills',
        modifications:
          'Frontmatter normalizado al formato universal de Aether; los scripts Python (scripts/*.py) quedaron fuera porque el formato de paquete solo admite .md — el skill indica cómo recrearlos.',
      }
    },
  },
]

for (const def of skillPackages) {
  const result = def.build()
  const licenseText = def.license.source ? readIfExists(src(def.license.source)) : null
  const licenseFile =
    licenseText ??
    `Este paquete empaqueta contenido de terceros.\n\nLICENCIA: ver NOTICE.md — ${def.license.note}\n`
  built.push({
    slug: def.slug,
    id: `ecc:${def.slug}`,
    name: def.name,
    version: def.version,
    minAppVersion: '0.5.2',
    description: def.description,
    upstream: def.upstream,
    licenseNote: def.license.note,
    files: {
      ...result.files,
      LICENSE: strToU8(licenseFile),
      'NOTICE.md': strToU8(
        buildNotice(
          { name: def.name, version: def.version, upstream: def.upstream, licenseNote: def.license.note },
          result.summary,
          result.modifications,
        ) + (typeof def.noticeExtra === 'function' ? `\n${def.noticeExtra()}` : ''),
      ),
    },
    reportLines: [
      `### ${def.name} (\`ecc:${def.slug}\` v${def.version})`,
      '',
      `- ${result.summary}`,
      `- Licencia: ${def.license.note}`,
      '',
    ],
  })
}

// ============================================================
// 8..12) Paquetes nuevos (pkgs-v1.0.2): Office (terceros) + 4 originales
// ============================================================

const repoLicenseText = readIfExists(path.join(REPO, 'LICENSE')) ?? ''

/** NOTICE para contenido ORIGINAL de Aether (sin atribución a terceros) */
function buildOriginalNotice(pkg, includedSummary) {
  return [
    `# NOTICE — ${pkg.name} v${pkg.version}`,
    '',
    `Este paquete contiene contenido ORIGINAL de Aether IDE (Pixel Alquimia Studios).`,
    '',
    `## Contenido`,
    `- ${includedSummary}`,
    `- Fecha de empaquetado: ${new Date().toISOString().slice(0, 10)}`,
    '',
    `## Licencia`,
    `Apache License 2.0 — el texto completo va en el archivo LICENSE de la raíz de este paquete.`,
    '',
    BUILT_BY,
    '',
  ].join('\n')
}

/** Lee skills/<carpeta>/SKILL.md de una fuente y las indexa como skills */
function collectSkillsFromFolders(sourceDir, origin) {
  const files = {}
  const names = []
  for (const entry of fs.readdirSync(sourceDir)) {
    const skillPath = path.join(sourceDir, entry, 'SKILL.md')
    if (!fs.existsSync(skillPath)) continue
    const skill = toSkillFile(skillPath, entry, null, origin)
    files[`skills/${slugify(entry)}.md`] = strToU8(skill.content)
    names.push(entry)
  }
  return { files, names }
}

// --- 8) Office Skills (terceros: anthropics/skills, Apache 2.0) ---
{
  const dir = src('anthropic-office-skills', 'skills')
  if (!fs.existsSync(path.join(dir, 'docx'))) {
    console.error(`No encontré ${dir}/docx — falta la fuente de Office skills.`)
    process.exit(1)
  }
  const { files, names } = collectSkillsFromFolders(dir, 'ecc')
  const licenseText = readIfExists(path.join(dir, 'docx', 'LICENSE.txt')) ?? ''
  built.push({
    slug: 'office-skills',
    id: 'ecc:office-skills',
    name: 'Office Skills',
    version: '1.0.0',
    minAppVersion: '0.5.2',
    description:
      'Skills oficiales de Anthropic para documentos Office: crear y editar .docx, presentaciones .pptx y hojas .xlsx con el código como fuente de verdad',
    upstream:
      'https://github.com/anthropics/skills (skills docx, pptx y xlsx; fuente local anthropic-office-skills)',
    licenseNote:
      'Apache License 2.0 — texto completo incluido en LICENSE (LICENSE.txt del upstream, copiado literal). Atribución adicional en NOTICE.md, que incorpora el THIRD_PARTY_NOTICES.md del upstream.',
    files: {
      ...files,
      LICENSE: strToU8(licenseText),
      'NOTICE.md': strToU8(
        buildNotice(
          {
            name: 'Office Skills',
            version: '1.0.0',
            upstream: 'https://github.com/anthropics/skills',
            licenseNote:
              'Apache License 2.0 — texto completo incluido en LICENSE (LICENSE.txt del upstream, copiado literal).',
          },
          `3 skills oficiales de Anthropic (${names.join(', ')}), una por formato de Office`,
          'Frontmatter normalizado al formato universal de Aether; los scripts Python (scripts/*.py) y esquemas XSD quedaron fuera porque el formato de paquete solo admite .md — cada skill indica cómo reproducir los flujos.',
        ) + (fs.existsSync(src('anthropic-office-skills', 'THIRD_PARTY_NOTICES.md'))
          ? `\n---\n\n# THIRD_PARTY_NOTICES (upstream, copiado literal)\n\n${fs.readFileSync(src('anthropic-office-skills', 'THIRD_PARTY_NOTICES.md'), 'utf8')}`
          : ''),
      ),
    },
    reportLines: [
      `**Skills incluidas (${names.length}):** ${names.join(', ')}`,
      '',
      'Scripts Python del upstream excluidos (el formato solo admite .md).',
    ],
  })
}

// --- 9..11) Skills originales de Aether (testing / devops / a11y-perf) ---
const originalSkillPackages = [
  {
    slug: 'testing-skills',
    name: 'Testing Skills',
    version: '1.0.0',
    description:
      '5 skills de testing originales de Aether: Vitest, Playwright E2E, pytest, disciplina TDD y dobles de prueba (mocks con criterio)',
    sourceDir: 'testing-skills',
  },
  {
    slug: 'devops-skills',
    name: 'DevOps Skills',
    version: '1.0.0',
    description:
      '5 skills de DevOps originales de Aether: GitHub Actions, Docker, Compose, Kubernetes básico y automatización de releases con SemVer',
    sourceDir: 'devops-skills',
  },
  {
    slug: 'a11y-perf-skills',
    name: 'A11y & Perf Skills',
    version: '1.0.0',
    description:
      '5 skills de accesibilidad y rendimiento originales de Aether: auditoría WCAG 2.2, HTML semántico, formularios accesibles, Core Web Vitals y rendimiento React',
    sourceDir: 'a11y-perf-skills',
  },
]

for (const def of originalSkillPackages) {
  const dir = src('aether-originals', def.sourceDir, 'skills')
  if (!fs.existsSync(dir)) {
    console.error(`No encontré ${dir} — falta la fuente de ${def.name}.`)
    process.exit(1)
  }
  const { files, names } = collectSkillsFromFolders(dir, 'aether')
  built.push({
    slug: def.slug,
    id: `ecc:${def.slug}`,
    name: def.name,
    version: def.version,
    minAppVersion: '0.5.2',
    description: def.description,
    upstream: `Contenido original de Aether IDE (fuente local aether-originals/${def.sourceDir})`,
    licenseNote:
      'Apache License 2.0 — contenido original de Pixel Alquimia Studios, texto completo incluido en LICENSE.',
    files: {
      ...files,
      LICENSE: strToU8(repoLicenseText),
      'NOTICE.md': strToU8(
        buildOriginalNotice(def, `${names.length} skills originales (${names.join(', ')})`),
      ),
    },
    reportLines: [`**Skills originales incluidas (${names.length}):** ${names.join(', ')}`],
  })
}

// --- 12) Aether Agents (4 agentes originales, ya en formato universal) ---
{
  const dir = src('aether-originals', 'agents', 'agents')
  if (!fs.existsSync(dir)) {
    console.error(`No encontré ${dir} — falta la fuente de Aether Agents.`)
    process.exit(1)
  }
  const files = {}
  const included = []
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md'))) {
    const raw = fs.readFileSync(path.join(dir, f), 'utf8')
    const fm = parseFrontmatter(raw)
    if (!fm || !fm.name) {
      console.error(`Agente ${f} sin frontmatter parseable — revisa la fuente.`)
      process.exit(1)
    }
    files[`agents/${f}`] = strToU8(raw)
    included.push(fm.name)
  }
  if (included.length === 0) {
    console.error('Ningún agente original encontrado — revisa la fuente.')
    process.exit(1)
  }
  built.push({
    slug: 'aether-agents',
    id: 'ecc:aether-agents',
    name: 'Aether Agents',
    version: '1.0.0',
    // Los agentes escriben archivos mediados: requiere el flujo de tarjetas
    // Aceptar todo/Cancelar edición (v0.6.0)
    minAppVersion: '0.6.0',
    description:
      '4 subagentes originales de Aether: /docs (documentador), /refactor (refactorización segura por pasos), /test-writer (tests con el framework del proyecto) y /commit (mensajes Conventional Commits). Las escrituras siempre con aprobación',
    upstream: 'Contenido original de Aether IDE (fuente local aether-originals/agents)',
    licenseNote:
      'Apache License 2.0 — contenido original de Pixel Alquimia Studios, texto completo incluido en LICENSE.',
    files: {
      ...files,
      LICENSE: strToU8(repoLicenseText),
      'NOTICE.md': strToU8(
        buildOriginalNotice(
          { name: 'Aether Agents', version: '1.0.0' },
          `4 subagentes originales (${included.join(', ')}) con edición mediada`,
        ),
      ),
    },
    reportLines: [
      `**Agentes originales incluidos (${included.length}):**`,
      '',
      ...included.map((n) => `- ${n} ✏️`),
    ],
  })
}

// ============================================================
// Manifiestos + LICENSE/NOTICE ya montados: escribir zips + catálogo
// ============================================================
fs.mkdirSync(OUT_DIR, { recursive: true })
const catalogPackages = []
const report = [
  `# Reporte de conversión → paquetes universales (v0.6.0, Fase 5)`,
  '',
  `- Fecha: ${new Date().toISOString()}`,
  `- Fuentes: \`Packages-downloadable/sources/\` (gitignored)`,
  `- Todos los zips incluyen \`LICENSE\` + \`NOTICE.md\` en su raíz`,
  `- Tag de release: \`${TAG}\``,
  '',
]

for (const pkg of built) {
  const manifest = {
    id: pkg.id,
    name: pkg.name,
    description: pkg.description,
    version: pkg.version,
    minAppVersion: pkg.minAppVersion,
  }
  const zipFiles = { ...pkg.files, 'package.json': strToU8(JSON.stringify(manifest, null, 2)) }
  const zipBytes = zipSync(zipFiles, { level: 6 })
  const zipPath = path.join(OUT_DIR, `${pkg.slug}.zip`)
  fs.writeFileSync(zipPath, zipBytes)
  const sha256 = createHash('sha256').update(zipBytes).digest('hex')
  catalogPackages.push({
    id: pkg.id,
    name: pkg.name,
    description: pkg.description,
    version: pkg.version,
    url: `${RELEASE_URL_BASE}/${pkg.slug}.zip`,
    sha256,
    sizeBytes: zipBytes.length,
  })
  console.log(`zip: ${pkg.slug}.zip (${(zipBytes.length / 1024).toFixed(0)} KB, sha256 ${sha256.slice(0, 12)}…)`)
  report.push(
    `## ${pkg.name} (\`${pkg.id}\` v${pkg.version})`,
    '',
    `- sha256: \`${sha256}\``,
    `- Tamaño: ${(zipBytes.length / 1024).toFixed(0)} KB`,
    '',
    ...(pkg.reportLines.length > 0 ? pkg.reportLines : [`- ${pkg.description}`]),
    '',
  )
}

const index = { packages: catalogPackages }
const indexPath = path.join(OUT_DIR, 'index.json')
fs.writeFileSync(indexPath, JSON.stringify(index, null, 2))
console.log(`índice: ${indexPath} (${catalogPackages.length} paquetes)`)
report.push(`## Catálogo`, '', `Paquetes: ${catalogPackages.map((p) => `\`${p.id}\``).join(', ')}`, '', BUILT_BY, '')

// Firma minisign (clave privada FUERA del repo; password desde <clave>.password)
if (!fs.existsSync(KEYSEC)) {
  console.error(`\nNo encontré la clave privada de firma en: ${KEYSEC}`)
  process.exit(1)
}
const sigPath = path.join(OUT_DIR, 'index.json.minisig')
execFileSync(
  'cargo',
  [
    'run', '--quiet', '--release', '--manifest-path', path.join(SIGNER, 'Cargo.toml'),
    '--', 'sign', '--sec', KEYSEC, '--data', indexPath, '--out', sigPath,
  ],
  { stdio: 'inherit' },
)
execFileSync(
  'cargo',
  [
    'run', '--quiet', '--release', '--manifest-path', path.join(SIGNER, 'Cargo.toml'),
    '--', 'verify', '--pub', KEYSEC.replace(/\.key$/, '.pub'), '--data', indexPath, '--sig', sigPath,
  ],
  { stdio: 'inherit' },
)

const reportPath = path.join(REPO, 'Packages-downloadable', 'conversion-report.md')
fs.writeFileSync(reportPath, report.join('\n'))
console.log(`reporte: ${reportPath}`)
console.log(`\nLISTO — ${built.length} paquetes, catálogo firmado con Minisign (tag ${TAG})`)
