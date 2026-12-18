// Test de cableado (Lote F 0.3a): ninguna tool del agente puede modificar la
// URL o la key del proveedor personalizado, ni ninguna key en general
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let failures = 0
function check(name, cond, detail) {
  if (cond) console.log('  OK  ' + name)
  else {
    failures++
    console.error('  FAIL  ' + name + (detail ? ' - ' + detail : ''))
  }
}

// 1. Los comandos invoke de tools.ts están en una allowlist de solo-lectura
//    + escritura controlada de archivos/terminal
const toolsSrc = fs.readFileSync(path.join(root, 'src', 'lib', 'agent', 'tools.ts'), 'utf8')
const invoked = [...toolsSrc.matchAll(/invoke(?:WithRetry)?[<(][^'"]*['"]([a-z_]+)['"]/gi)].map(
  (m) => m[1],
)
const ALLOWED_AGENT_COMMANDS = new Set([
  'read_file',
  'read_file_range',
  'search_files',
  'read_dir',
  'file_exists',
  'write_file',
  // v0.6.0 (Fase 1): borrado contenido al workspace (delete_file en Rust
  // prohíbe la raíz y canonicaliza contra el workspace del backend)
  'delete_file',
  // v0.7.0 (Fase 3): diagnostics del LSP (solo lectura del store global)
  'lsp_diagnostics',
  'execute_command',
  // v0.5.0 (Paso 5): herramientas web de SOLO LECTURA - Rust las valida
  // (allowlist, blocklist de IPs, MIME) y jamás tocan keys ni la URL custom
  'web_search',
  'fetch_url',
  'fetch_url_requires_confirmation',
  // v0.5.0 (Paso 8): skills lazy - lectura contenida en appData/packages
  'packages_read_file',
])
check('tools.ts invoca comandos', invoked.length >= 6, JSON.stringify(invoked))
for (const cmd of invoked) {
  check(`comando permitido: ${cmd}`, ALLOWED_AGENT_COMMANDS.has(cmd))
}

// 2. NADA del código del agente puede tocar keychain o la URL del custom
const FORBIDDEN = [
  'set_api_key',
  'delete_api_key',
  'set_custom_base_url',
  'get_custom_base_url',
  'saveApiKey',
  'deleteApiKey',
  'saveCustomBaseUrl',
  'getCustomBaseUrl',
  'set_custom_base',
]
const agentDir = path.join(root, 'src', 'lib', 'agent')
const agentFiles = fs.readdirSync(agentDir).filter((f) => f.endsWith('.ts'))
for (const f of agentFiles) {
  const src = fs.readFileSync(path.join(agentDir, f), 'utf8')
  for (const bad of FORBIDDEN) {
    check(`${f} no referencia ${bad}`, !src.includes(bad))
  }
}

// 3. AGENT_TOOLS es una lista cerrada (FS/comandos + web + skills lazy +
//    delete_file y ask_user de v0.6.0)
//    (se extraen por regex del source: el archivo usa alias "@/..." que node
//    no resuelve, así que no se importa directamente)
const toolNames = [...toolsSrc.matchAll(/^\s+name: '([a-z_]+)',$/gm)].map((m) => m[1]).sort()
check(
  'AGENT_TOOLS = 13 tools (+ get_diagnostics, v0.7.0)',
  JSON.stringify(toolNames) ===
    JSON.stringify([
      'ask_user',
      'delete_file',
      'design_search',
      'execute_command',
      'fetch_url',
      'get_diagnostics',
      'list_directory',
      'read_file',
      'read_skill',
      'search_files',
      'search_skills',
      'web_search',
      'write_file',
    ]),
  JSON.stringify(toolNames),
)

console.log(failures === 0 ? '\nTODO OK' : `\n${failures} FALLOS`)
process.exit(failures === 0 ? 0 : 1)
