import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mod = await import(pathToFileURL(path.join(root, 'src', 'lib', 'workspace', 'orphanTabs.ts')).href)
let failures = 0
function check(name, cond, detail) { if (cond) console.log('  OK  ' + name); else { failures++; console.error('  FAIL  ' + name + (detail ? ' - ' + detail : '')) } }

// Árbol estilo Rust (backslashes en Windows)
const tree = [
  { path: 'C:\\ws\\src\\main.ts', name: 'main.ts', kind: 'file' },
  { path: 'C:\\ws\\src\\lib.ts', name: 'lib.ts', kind: 'file' },
  { path: 'C:\\ws\\README.md', name: 'README.md', kind: 'file' },
  { path: 'C:\\ws\\src', name: 'src', kind: 'directory', children: [] },
]
const keys = mod.collectFilePathKeys(tree)
check('collectFilePathKeys reúne solo archivos (3)', keys.size === 3, `${keys.size}`)

const ws = 'C:\\ws'
const orphans = (tabs) => mod.findOrphanTabs(tabs, keys, ws)

console.log('== findOrphanTabs (B-12) ==')
check(
  'archivo borrado externamente → huérfana',
  JSON.stringify(orphans([{ id: 'C:/ws/src/gone.ts', isDirty: false }])) === '["C:/ws/src/gone.ts"]',
)
check('archivo existente → NO huérfana (separadores mezclados)', orphans([{ id: 'C:/ws/src/main.ts', isDirty: false }]).length === 0)
check('dirty con archivo borrado → NO se cierra (guarda edición)', orphans([{ id: 'C:/ws/src/gone.ts', isDirty: true }]).length === 0)
check('fuera del workspace → NO huérfana', orphans([{ id: 'C:/otro/gone.ts', isDirty: false }]).length === 0)
check('la propia raíz no es huérfana', orphans([{ id: 'C:/ws', isDirty: false }]).length === 0)
check('mixto: solo la huérfana se devuelve', orphans([
  { id: 'C:\\ws\\README.md', isDirty: false },
  { id: 'C:/ws/src/gone.ts', isDirty: false },
  { id: 'C:/ws/src/lib.ts', isDirty: true },
]).join(',') === 'C:/ws/src/gone.ts')

if (failures > 0) {
  console.error(`\n${failures} fallos`)
  process.exit(1)
}
console.log('\nTODO OK')
