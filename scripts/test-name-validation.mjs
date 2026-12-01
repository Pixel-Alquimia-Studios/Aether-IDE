import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const naming = await import(pathToFileURL(path.join(root, 'src', 'lib', 'workspace', 'naming.ts')).href)
let failures = 0
function check(name, cond, detail) { if (cond) console.log('  OK  ' + name); else { failures++; console.error('  FAIL  ' + name + (detail ? ' - ' + detail : '')) } }

console.log('== validateNewName: nombres válidos ==')
check('main.rs', naming.validateNewName('main.rs') === 'ok')
check('Mi Archivo-1_v2.ts', naming.validateNewName('Mi Archivo-1_v2.ts') === 'ok')
check('.gitignore (empieza por punto)', naming.validateNewName('.gitignore') === 'ok')
check('CamelCase.TXT', naming.validateNewName('CamelCase.TXT') === 'ok')
check('constructor.ts (stem NO reservado)', naming.validateNewName('constructor.ts') === 'ok')

console.log('== validateNewName: caracteres inválidos (B-07) ==')
for (const bad of ['a<b', 'a>b', 'a"b', 'a|b', 'a?b', 'a*b', 'a/b', 'a\\b', 'a:b']) {
  check(`"${bad}" inválido`, naming.validateNewName(bad) === 'invalid')
}
check('vacío inválido', naming.validateNewName('') === 'invalid')

console.log('== validateNewName: nombres reservados de Windows ==')
for (const bad of ['CON', 'con.txt', 'NUL', 'nul.md', 'COM1', 'lpt3.TS', 'Aux']) {
  check(`"${bad}" reservado`, naming.validateNewName(bad) === 'reserved')
}

console.log('== validateNewName: puntos/espacios finales ==')
check('archivo. inválido', naming.validateNewName('archivo.') === 'invalid')
check('archivo␣ (espacio final) inválido', naming.validateNewName('archivo ') === 'invalid')

if (failures > 0) {
  console.error(`\n${failures} fallos`)
  process.exit(1)
}
console.log('\nTODO OK')
