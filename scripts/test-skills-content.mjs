// Test de contenido de skills y prompts de agentes (0.4.1, Fase 0.5-B/C)
// Valida: prohibidos, menciones de herramientas (analogía vs imperativo),
// presupuesto del system prompt y atribución MIT. Las secciones clave se
// comprueban SOLO en los archivos ya restaurados (RESTORED_SECTIONS).
// Ejecución: node scripts/test-skills-content.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const RES = path.join(root, 'src', 'resources', 'subagents')
let failures = 0
let warnings = 0
function fail(name, detail) {
  failures++
  console.error(`  FAIL  ${name}${detail ? ` - ${detail}` : ''}`)
}
function warn(name, detail) {
  warnings++
  console.warn(`  AVISO  ${name}${detail ? ` - ${detail}` : ''}`)
}
function check(name, cond, detail) {
  if (cond) console.log(`  OK  ${name}`)
  else fail(name, detail)
}

// Archivos derivados: 4 prompts de agentes + skills (README no deriva de nada)
const AGENTS = ['bugbot.md', 'secbot.md', 'auditbot.md', 'uxbot.md']
const SKILLS = fs.readdirSync(path.join(RES, 'skills')).filter((f) => f.endsWith('.md') && f !== 'README.md')
const ALL_FILES = [...AGENTS.map((f) => `agents/${f}`), ...SKILLS.map((f) => `skills/${f}`)]
const read = (rel) => fs.readFileSync(path.join(RES, rel), 'utf8')

// Restauración en curso (Fase 1a/1b/1c): los archivos listados aquí ya fueron
// restaurados y se les exigen sus secciones clave. Se actualiza por fase.
const RESTORED_SECTIONS = {
  'agents/bugbot.md': [
    'Proceso de revisión',
    'Pre-Report Gate',
    'requieren prueba',
    'cero hallazgos',
    'Formato del resumen',
  ],
  'skills/qa-checklist.md': [
    'Checklist de revisión',
    'CRITICAL',
    'React',
    'Node',
    'Performance',
    'falsos positivos',
    'código generado por IA',
    'aether-findings',
  ],
  'skills/typescript-patterns.md': [
    'CRITICAL',
    'type safety',
    'async',
    'manejo de errores',
    'Node\\.js',
    'React',
    'performance',
    'aether-findings',
  ],
  'agents/secbot.md': [
    'Responsabilidades principales',
    'Pre-Report Gate',
    'requieren prueba',
    'Proceso de revisión',
    'OWASP Top 10',
    'Principios clave',
    'CRITICAL',
  ],
  'agents/auditbot.md': [
    'Protocolo de dos pasadas',
    'PASADA 1',
    'PASADA 2',
    'Anti-duplicación',
    'Pre-Report Gate',
  ],
  'skills/security-checklist.md': [
    'OWASP Top 10',
    'XXE',
    'rate limiting',
    'falsos positivos',
    'aether-findings',
  ],
  'skills/ux-checklist.md': [
    'Performance de render',
    'Formularios y feedback',
    'Navegación',
    'Gráficas y datos',
    'design_search',
    'falsos positivos',
    'aether-findings',
  ],
  'skills/rust-patterns.md': [
    'CRITICAL',
    'manejo de errores',
    'ownership',
    'concurrencia',
    'performance',
    'aether-findings',
  ],
}

// ============ 1. Prohibidos: fallo directo ============
console.log('== Prohibidos (fallo directo en todos los archivos) ==')
const BANNED = [
  'write_file',
  'execute_command',
  'Bash',
  'Prompt Defense Baseline',
  'Approval Criteria',
]
for (const rel of ALL_FILES) {
  const text = read(rel)
  for (const b of BANNED) {
    if (text.includes(b)) fail(`${rel}: contiene prohibido "${b}"`)
  }
}

// ============ 1b. Sin identificadores del proyecto de prueba (anti-sobreajuste) ============
// Los ejemplos de skills y prompts no deben copiar los nombres del fixture
// review-demo: los principios van genéricos, no calzados a un caso concreto.
console.log('== Sin identificadores del fixture review-demo ==')
const FIXTURE_IDENTIFIERS = [
  'review-demo',
  'fetchUser',
  'UserProfile',
  'loadConfig',
  'handleUploadStatus',
  'readFileForUser',
  'startSync',
  'parsePageNumber',
  'pageOffset',
  'demo-secret',
]
for (const rel of ALL_FILES) {
  const text = read(rel)
  for (const id of FIXTURE_IDENTIFIERS) {
    if (text.toLowerCase().includes(id.toLowerCase())) {
      fail(`${rel}: contiene el identificador del fixture "${id}"`)
    }
  }
}

// ============ 2. Términos-herramienta: analogía vs imperativo ============
console.log('== Menciones de herramientas (criterio de lectura, no órdenes) ==')
const TOOLS = [
  'mypy', 'ruff', 'bandit', 'eslint', 'npm audit', 'cargo clippy', 'go vet',
  'mvn', 'tsc', 'prettier', 'vitest', 'jest', 'git diff --staged', 'git log --oneline',
]
// Términos con límites de palabra: "tsconfig" NO es una mención de "tsc"
// Imperativo: verbo de ejecución INMEDIATAMENTE antes del término (con
// artículos intermedios permitidos). "La llamada a la API corre sin X" NO lo es.
const imperativeBefore = (text, idx) =>
  /(?:ejecuta|corre|lanza|run)(?:\s+(?:el|la|los|las|tu|este|ese|ese\s+comando))*\s+$/i.test(
    text.slice(Math.max(0, idx - 40), idx + 1),
  )
// "usa X para validar/comprobar" en las cercanías del término
const looksLikeUseForValidation = (text, idx, len) =>
  /usa\s+\S+[^.\n]{0,40}\s+(?:para|to)\s+(?:validar|comprobar|check)/i.test(
    text.slice(Math.max(0, idx - 60), idx + len + 60),
  )
// Marcador FUERTE de analogía (NO "como" ni "similar")
const STRONG_MARKER = /a lo |al estilo de|equivalente a|leyendo|en vez de/i
const WINDOW = 120
for (const rel of ALL_FILES) {
  const text = read(rel)
  const hay = text.toLowerCase()
  for (const tool of TOOLS) {
    const needle = tool.toLowerCase()
    let idx = hay.indexOf(needle)
    while (idx !== -1) {
      // límites de palabra: "tsconfig" no es una mención de "tsc"
      const before = idx === 0 ? ' ' : hay[idx - 1]
      const after = idx + needle.length >= hay.length ? ' ' : hay[idx + needle.length]
      if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) {
        const from = Math.max(0, idx - WINDOW)
        const to = Math.min(text.length, idx + needle.length + WINDOW)
        const context = text.slice(from, to)
        const where = `${rel} (${tool})`
        const isImperative =
          imperativeBefore(text, idx) || looksLikeUseForValidation(text, idx, needle.length)
        if (isImperative) {
          fail(`${where}: contexto imperativo alrededor de la herramienta`, context.replace(/\n/g, ' ').slice(0, 160))
        } else if (STRONG_MARKER.test(context)) {
          // OK: mención como criterio de lectura
        } else if (RESTORED_SECTIONS[rel]) {
          fail(`${where}: mención sin marcador de analogía en archivo restaurado`, context.replace(/\n/g, ' ').slice(0, 160))
        } else {
          warn(`${where}: mención sin marcador (archivo sin restaurar)`)
        }
      }
      idx = hay.indexOf(needle, idx + needle.length)
    }
  }
}

// ============ 3. Presupuesto del system prompt por bot ============
// Estimación: bytes UTF-8 / 4 (aproximación de tokens; el texto real depende
// del tokenizador del proveedor). AVISO a partir de 6000 y FALLO a partir de 8000.
console.log('== Presupuesto del system prompt (estimación bytes/4) ==')
const BUDGET_WARN_TOKENS = 6000
const BUDGET_FAIL_TOKENS = 8000
const subagentsTs = fs.readFileSync(path.join(root, 'src', 'lib', 'agent', 'subagents.ts'), 'utf8')
const READ_ONLY = /const READ_ONLY_RULES = `([\s\S]*?)`/.exec(subagentsTs)[1]
const FINDINGS = /const FINDINGS_FORMAT = `([\s\S]*?)`/m.exec(subagentsTs)[1]
const b = (t) => Buffer.byteLength(t, 'utf8')

function skillsFor(bot, langs) {
  const out = []
  for (const f of SKILLS) {
    const text = read(`skills/${f}`)
    const applies = /applies_to:\s*\[([^\]]*)\]/.exec(text)
    if (!applies || !applies[1].split(',').map((s) => s.trim()).includes(bot)) continue
    const langsM = /languages:\s*\[([^\]]*)\]/.exec(text)
    if (langsM) {
      const need = langsM[1].split(',').map((s) => s.trim())
      if (!need.some((l) => langs.has(l))) continue
    }
    out.push(text)
  }
  return out
}
const AGENT_FILE = { qa: 'agents/bugbot.md', security: 'agents/secbot.md', audit: 'agents/auditbot.md', ux: 'agents/uxbot.md' }
const SCENARIOS = {
  TypeScript: new Set(['typescript']),
  'TypeScript+Rust': new Set(['typescript', 'rust']),
  Python: new Set(['python']),
  'Workspace vacío': new Set([]),
}
let overBudget = false
let warnBudget = false
for (const [label, langs] of Object.entries(SCENARIOS)) {
  for (const bot of ['qa', 'security', 'audit', 'ux']) {
    let total = b(read(AGENT_FILE[bot])) + b(READ_ONLY) + b(FINDINGS) + 16
    for (const s of skillsFor(bot, langs)) total += b(s)
    const tokens = Math.round(total / 4)
    if (tokens > BUDGET_FAIL_TOKENS) overBudget = true
    else if (tokens > BUDGET_WARN_TOKENS) warnBudget = true
    const mark =
      tokens > BUDGET_FAIL_TOKENS ? ' EXCEDE (FALLO)' : tokens > BUDGET_WARN_TOKENS ? ' (aviso)' : ''
    console.log(`  ${bot.padEnd(9)} ${label.padEnd(16)} ~${tokens} tok (${total} B)${mark}`)
  }
}
check(`presupuesto: ningún bot supera ${BUDGET_FAIL_TOKENS} tokens`, !overBudget)
if (warnBudget && !overBudget) {
  warn(`algunos bots superan ${BUDGET_WARN_TOKENS} tokens (tope de fallo: ${BUDGET_FAIL_TOKENS})`)
}

// ============ 4. Atribución MIT en cada archivo derivado ============
console.log('== Atribución MIT ==')
for (const rel of ALL_FILES) {
  const text = read(rel)
  if (!/MIT/i.test(text)) fail(`${rel}: sin atribución MIT`)
}

// ============ 4b. Aviso de reporte sin lecturas (0.4.1-B ajuste) ============
console.log('== Aviso de reporte sin lecturas ==')
const i18n = fs.readFileSync(path.join(root, 'src/lib/i18n.ts'), 'utf8')
// La REGLA de alcance va UNA sola vez en READ_ONLY_RULES y sin copiar en agents
const scopeCount = (subagentsTs.match(/nunca concluyas/g) || []).length
check('regla de alcance presente UNA vez en READ_ONLY_RULES', scopeCount === 1, `${scopeCount} veces`)
const agentsWithScopeRule = AGENTS.filter((f) => read(`agents/${f}`).includes('nunca concluyas'))
check('la regla de alcance NO se copia en agents/*.md', agentsWithScopeRule.length === 0, agentsWithScopeRule.join(', '))
// Los 3 bots condicionan el "cero hallazgos" a haber leído el código
for (const f of ['bugbot.md', 'secbot.md', 'auditbot.md']) {
  check(`${f}: cero hallazgos condicionado a lecturas`, read(`agents/${f}`).includes('después de haber leído el código'))
}
// El contador de lecturas y el flag del step en el bucle
const agentStore = fs.readFileSync(path.join(root, 'src/stores/agentStore.ts'), 'utf8')
check(
  'agentStore cuenta las lecturas del subagente (solo exitosas, B-02)',
  /READ_COUNTING_TOOLS\.has\(call\.name\)/.test(agentStore) &&
    /readCalls\+\+/.test(agentStore) &&
    /!output\.startsWith\('ERROR:'\)/.test(agentStore),
)
check(
  'agentStore marca unverified cuando readCalls === 0',
  /unverified: readCalls === 0/.test(agentStore),
)
check('FindingsReport muestra el aviso i18n', fs.readFileSync(path.join(root, 'src/components/ai/FindingsReport.tsx'), 'utf8').includes('findings.unverified'))
check('aviso i18n en EN, ES y pt-BR', (i18n.match(/'findings\.unverified'/g) || []).length === 3)

// ============ 4c. Cobertura y textos de bucle (0.4.1-C) ============
console.log('== Cobertura y mensajes de bucle (0.4.1-C) ==')
const agentStoreSrc = fs.readFileSync(path.join(root, 'src/stores/agentStore.ts'), 'utf8')
// Texto de resultado para subagentes: empuja a seguir, no a cerrar
check(
  'resultado subagente empuja a continuar la revisión',
  agentStoreSrc.includes('Continúa la revisión: aún pueden quedar archivos por leer. Cuando hayas leído el código del alcance, emite el reporte final.'),
)
check(
  'Modo Agente conserva su texto de resultado',
  agentStoreSrc.includes('Continúa con la tarea o, si ya terminaste, responde al usuario con un resumen.'),
)
check(
  'anotación de assistant MÍNIMA para subagentes',
  agentStoreSrc.includes("[Llamaste a la herramienta ${response.calls.map((c) => c.name).join(', ')}.]"),
)
// Historial nativo pendiente, anotado junto al bucle
check(
  'historial nativo anotado como pendiente 0.4.2/0.5.0',
  /PENDIENTE \(0\.4\.2\/0\.5\.0\): historial de herramientas NATIVO/.test(agentStoreSrc),
)
// Tope de llamadas y repetición
check('tope de 60 llamadas a herramientas', agentStoreSrc.includes('MAX_TOOL_CALLS_SUBAGENT'))
check('aviso por repetición de llamada', agentStoreSrc.includes('con los mismos argumentos 3 veces'))
check('cierre por repetición', agentStoreSrc.includes('Has repetido la misma llamada 4 veces'))
// design_search solo /ux
check(
  'design_search excluida de qa/security/audit',
  /subagent\.id !== 'ux'/.test(agentStoreSrc),
)

// ============ 5. Secciones clave en archivos restaurados ============
console.log('== Secciones clave (archivos restaurados) ==')
const restoredCount = Object.keys(RESTORED_SECTIONS).length
if (restoredCount === 0) console.log('  (ningún archivo restaurado aún)')
for (const [rel, sections] of Object.entries(RESTORED_SECTIONS)) {
  const text = read(rel)
  for (const section of sections) {
    if (!new RegExp(section, 'i').test(text)) fail(`${rel}: falta la sección clave "${section}"`)
  }
}

console.log(
  failures === 0
    ? `\nTODO OK${warnings > 0 ? ` (${warnings} avisos)` : ''}`
    : `\n${failures} FALLOS${warnings > 0 ? `, ${warnings} avisos` : ''}`,
)
process.exit(failures === 0 ? 0 : 1)
