import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rules = await import(pathToFileURL(path.join(root, 'src', 'lib', 'agent', 'projectRules.ts')).href)
let failures = 0
function check(name, cond, detail) { if (cond) console.log('  OK  ' + name); else { failures++; console.error('  FAIL  ' + name + (detail ? ' - ' + detail : '')) } }

console.log('== pickRulesFile (Fase 2 v0.7.0) ==')
check('.aether/rules.md gana sobre AGENTS.md', rules.pickRulesFile(['AGENTS.md', '.aether/rules.md']) === '.aether/rules.md')
check('AGENTS.md solo → gana AGENTS.md', rules.pickRulesFile(['AGENTS.md', 'README.md']) === 'AGENTS.md')
check('ninguno → null', rules.pickRulesFile(['README.md', 'src/main.ts']) === null)
check('separadores Windows normalizados', rules.pickRulesFile(['.aether\\rules.md']) === '.aether/rules.md')
check('ruta ./ prefijo tolerado', rules.pickRulesFile(['./AGENTS.md']) === 'AGENTS.md')

console.log('== sanitizeProjectRules ==')
check('trim de extremos', rules.sanitizeProjectRules('  reglas  \n') === 'reglas')
check('vacío → cadena vacía', rules.sanitizeProjectRules('   \n\n  ') === '')
check('conserva \\n y \\t', rules.sanitizeProjectRules('a\n\tb') === 'a\n\tb')
check('elimina caracteres de control', rules.sanitizeProjectRules('a\u0000b\u0007c\u007Fd') === 'abcd')
check('tope 4000 con marca de truncado', rules.sanitizeProjectRules('x'.repeat(5000)).length > 4000 && rules.sanitizeProjectRules('x'.repeat(5000)).includes('truncadas'))

if (failures > 0) {
  console.error(`\n${failures} fallos`)
  process.exit(1)
}
console.log('\nTODO OK')
