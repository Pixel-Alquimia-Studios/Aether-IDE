// Conversor ECC → paquetes universales (v0.5.0, Paso 7)
// Ejecución: node scripts/build-packages.mjs
//
// Lee las fuentes ORIGINALES (gitignored) y produce:
//   Packages-downloadable/packages/ecc-suite.zip   (paquete listo)
//   Packages-downloadable/packages/index.json      (catálogo con sha256)
//   Packages-downloadable/packages/index.json.minisig  (firma minisign)
//   Packages-downloadable/conversion-report.md     (incluidos/excluidos)
//
// REGLA DE INCLUSIÓN (sin equivalente read-only de Bash): se EXCLUYE todo
// agente cuyo frontmatter declare Write/Edit/Bash/Task/WebFetch/… o que NO
// declare tools (heredaría el set completo de Claude, que muta). Solo entran
// agentes de lectura pura (Read/Grep/Glob/LS/TodoWrite).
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

const VERSION = '1.0.0'
const TAG = `pkgs-v${VERSION}`
const REPO_SLUG = 'Pixel-Alquimia-Studios/Aether-IDE'
const RELEASE_URL_BASE = `https://github.com/${REPO_SLUG}/releases/download/${TAG}`
const OUT_DIR = path.join(REPO, 'Packages-downloadable', 'packages')
const SOURCES_DIR = path.join(REPO, 'Packages-downloadable', '_sources')

// Fuentes: _sources/ECC-main (canónico) o el ECC-main del repo como fallback
const eccCandidates = [path.join(SOURCES_DIR, 'ECC-main'), path.join(REPO, 'ECC-main')]
const ECC_DIR = eccCandidates.find((p) => fs.existsSync(path.join(p, 'agents')))
if (!ECC_DIR) {
  console.error(`No encontré las fuentes de ECC. Copia el repo de ECC en:`)
  console.error(`  ${path.join(SOURCES_DIR, 'ECC-main')}`)
  process.exit(1)
}

// Clave privada del catálogo (FUERA del repo)
const KEYSEC = process.env.PACKAGES_SIGNING_KEY ?? path.join(process.env.USERPROFILE ?? '', '.aether-keys', 'packages.key')
const SIGNER = path.join(REPO, 'scripts', 'packages-signer')

// --- Categorización heurística de agentes ECC ---
const CATEGORIES = [
  { name: 'seguridad', re: /security|vulnerab|harden|threat|pentest|cve|secret|auth/i },
  { name: 'arquitectura', re: /architect|planner|design-system|spec|migration/i },
  { name: 'ui-ux', re: /a11y|accessib|ui-|ux-|frontend|css|tailwind|design.*review|theme/i },
  { name: 'lenguajes', re: /(ts|typescript|react|vue|svelte|angular|go|golang|rust|java|kotlin|php|swift|flutter|dart|csharp|dotnet|python|ruby|rails|elixir|graphql|sql)/i },
  { name: 'calidad', re: /review|test|qa|debug|error|performance|optimiz/i },
  { name: 'devops', re: /build|deploy|devops|infra|kubernetes|docker|ci-|cloud|terraform|sre/i },
  { name: 'datos', re: /database|data-|schema|ml|ai-|prompt/i },
]
const EMOJI_BY_CATEGORY = {
  seguridad: '🛡️',
  arquitectura: '🏗️',
  'ui-ux': '🎨',
  lenguajes: '🔤',
  calidad: '🔍',
  devops: '⚙️',
  datos: '🗄️',
  general: '📦',
}
function categorize(name, description) {
  const hay = `${name} ${description}`
  for (const c of CATEGORIES) if (c.re.test(hay)) return c.name
  return 'general'
}
function emojiFor(category) {
  return EMOJI_BY_CATEGORY[category] ?? '📦'
}

// --- Filtro estricto de herramientas (Paso 7) ---
const READ_ONLY_TOOLS = new Set(['Read', 'Grep', 'Glob', 'LS', 'TodoWrite'])
const MUTATING_HINTS = [
  'Bash', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'NotebookRead',
  'Task', 'WebFetch', 'WebSearch', 'KillBash', 'BashOutput', 'ExitPlanMode',
]
function classifyTools(toolsField) {
  if (!toolsField || toolsField.trim() === '') {
    return { include: false, reason: 'sin lista de tools: heredaría el set completo de Claude (incluye Write/Edit/Bash)' }
  }
  const tools = toolsField.split(',').map((t) => t.trim()).filter(Boolean)
  const mutating = tools.filter((t) => MUTATING_HINTS.some((m) => t === m || t.startsWith('mcp__')))
  if (mutating.length > 0) {
    return { include: false, reason: `requiere ${mutating.join(', ')} — no existe equivalente de solo lectura para Bash/Write` }
  }
  const unknown = tools.filter((t) => !READ_ONLY_TOOLS.has(t))
  if (unknown.length > 0) {
    return { include: false, reason: `tools no reconocidas como solo lectura: ${unknown.join(', ')}` }
  }
  return { include: true, tools }
}

function slugify(name) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  return slug || 'agente'
}

function parseFrontmatter(raw) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw)
  if (!match) return null
  const [, header, body] = match
  const name = /^name:\s*(.+)$/m.exec(header)?.[1]?.trim()
  const description = /^description:\s*(.+)$/m.exec(header)?.[1]?.trim()
  const tools = /^tools:\s*(.+)$/m.exec(header)?.[1]?.trim()
  return { name, description, tools, body: body.trim() }
}

// ============================================================
console.log(`== Fuentes ECC: ${ECC_DIR} ==`)
const agentFiles = fs.readdirSync(path.join(ECC_DIR, 'agents')).filter((f) => f.endsWith('.md'))

const included = []
const excluded = []
const zipFiles = {}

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
  const slug = slugify(name)
  if (included.some((a) => a.slug === slug)) {
    excluded.push({ name, reason: `slug duplicado (${slug})` })
    continue
  }
  const category = categorize(name, fm.description ?? '')
  const frontmatter = [
    '---',
    `name: "${name}"`,
    `emoji: "${emojiFor(category)}"`,
    `slash: "${slug}"`,
    `description: "${(fm.description ?? '').replace(/"/g, "'").slice(0, 300)}"`,
    `category: "${category}"`,
    '---',
  ].join('\n')
  zipFiles[`agents/${slug}.md`] = strToU8(`${frontmatter}\n\n${fm.body}\n`)
  included.push({ slug, name, category, eccTools: verdict.tools.join(', ') })
}

// Skills: TODAS entran (son lazy — no viajan al system prompt, Paso 8)
let skillsCount = 0
const skillsDir = path.join(ECC_DIR, 'skills')
if (fs.existsSync(skillsDir)) {
  for (const dir of fs.readdirSync(skillsDir)) {
    const skillPath = path.join(skillsDir, dir, 'SKILL.md')
    if (!fs.existsSync(skillPath)) continue
    const raw = fs.readFileSync(skillPath, 'utf8')
    const fm = parseFrontmatter(raw)
    const name = fm?.name ?? dir
    if (!name || !fm) continue
    const frontmatter = [
      '---',
      `name: "${name.replace(/"/g, "'").slice(0, 100)}"`,
      `description: "${(fm.description ?? '').replace(/"/g, "'").slice(0, 300)}"`,
      `origin: "ecc"`,
      '---',
    ].join('\n')
    zipFiles[`skills/${dir}.md`] = strToU8(`${frontmatter}\n\n${fm.body}\n`)
    skillsCount++
  }
}

if (included.length === 0) {
  console.error('Ningún agente ECC pasó el filtro — revisa las fuentes.')
  process.exit(1)
}

// Manifiesto del paquete
const manifest = {
  id: 'ecc:ecc-suite',
  name: 'ECC Suite',
  description: `Subagentes de análisis de solo lectura y skills de la comunidad ECC (incluidos ${included.length} de ${agentFiles.length} agentes; los que requieren escritura o Bash quedaron fuera)`,
  version: VERSION,
  minAppVersion: '0.5.0',
}
zipFiles['package.json'] = strToU8(JSON.stringify(manifest, null, 2))

// ============================================================
console.log(`== Paquete: ${included.length} agentes incluidos, ${excluded.length} excluidos, ${skillsCount} skills ==`)

fs.mkdirSync(OUT_DIR, { recursive: true })
const zipBytes = zipSync(zipFiles, { level: 6 })
const zipPath = path.join(OUT_DIR, 'ecc-suite.zip')
fs.writeFileSync(zipPath, zipBytes)
const sha256 = createHash('sha256').update(zipBytes).digest('hex')
console.log(`zip: ${zipPath} (${(zipBytes.length / 1024).toFixed(0)} KB)`)

const index = {
  packages: [
    {
      id: 'ecc:ecc-suite',
      name: 'ECC Suite',
      description: manifest.description,
      version: VERSION,
      url: `${RELEASE_URL_BASE}/ecc-suite.zip`,
      sha256,
      sizeBytes: zipBytes.length,
    },
  ],
}
const indexPath = path.join(OUT_DIR, 'index.json')
fs.writeFileSync(indexPath, JSON.stringify(index, null, 2))
console.log(`índice: ${indexPath}`)

// Firma minisign (clave privada FUERA del repo)
if (!fs.existsSync(KEYSEC)) {
  console.error(`\nNo encontré la clave privada de firma en: ${KEYSEC}`)
  console.error(`Genera el par con:`)
  console.error(`  cargo run --release --manifest-path scripts/packages-signer/Cargo.toml -- keygen --pub <ruta.pub> --sec <ruta.key>`)
  console.error(`o define PACKAGES_SIGNING_KEY apuntando a la clave existente.`)
  process.exit(1)
}
const sigPath = path.join(OUT_DIR, 'index.json.minisig')
execFileSync(
  'cargo',
  ['run', '--quiet', '--release', '--manifest-path', path.join(SIGNER, 'Cargo.toml'), '--', 'sign', '--sec', KEYSEC, '--data', indexPath, '--out', sigPath],
  { stdio: 'inherit' },
)

// Verificación inmediata con la misma clave (sanity)
execFileSync(
  'cargo',
  ['run', '--quiet', '--release', '--manifest-path', path.join(SIGNER, 'Cargo.toml'), '--', 'verify', '--pub', KEYSEC.replace(/\.key$/, '.pub'), '--data', indexPath, '--sig', sigPath],
  { stdio: 'inherit' },
)

// ============================================================
// Reporte de conversión (se sube a GitHub: trazabilidad)
const report = [
  `# Reporte de conversión ECC → paquete universal`,
  ``,
  `- Fuente: \`${path.relative(REPO, ECC_DIR).replace(/\\/g, '/')}\``,
  `- Fecha: ${new Date().toISOString()}`,
  `- Paquete: \`ecc:ecc-suite\` v${VERSION} — \`${included.length}\` agentes incluidos, \`${excluded.length}\` excluidos, \`${skillsCount}\` skills`,
  `- sha256 del zip: \`${sha256}\``,
  ``,
  `## Agentes incluidos (${included.length})`,
  ``,
  `| Agent | Categoría | Tools ECC (todas read-only) |`,
  `|---|---|---|`,
  ...included.map((a) => `| ${a.name} | ${a.category} | ${a.eccTools} |`),
  ``,
  `## Agentes EXCLUIDOS (${excluded.length}) — y por qué`,
  ``,
  `| Agent | Motivo |`,
  `|---|---|`,
  ...excluded.map((e) => `| ${e.name} | ${e.reason} |`),
  ``,
  `> Sin equivalente de solo lectura para Bash/Write/Edit: todo agente que los`,
  `> requiera queda fuera. Los built-ins de Aether (BugBot, SecBot, AuditBot,`,
  `> UxBot) NO pueden ser sobrescritos por paquetes (ids sin prefijo reservados).`,
  ``,
].join('\n')
const reportPath = path.join(REPO, 'Packages-downloadable', 'conversion-report.md')
fs.writeFileSync(reportPath, report)
console.log(`reporte: ${reportPath}`)
console.log(`\nLISTO — ${included.length} agentes + ${skillsCount} skills en ecc-suite v${VERSION}`)
