import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mod = await import(pathToFileURL(path.join(root, 'src', 'lib', 'agent', 'askUser.ts')).href)
let failures = 0
function check(name, cond, detail) { if (cond) console.log('  OK  ' + name); else { failures++; console.error('  FAIL  ' + name + (detail ? ' - ' + detail : '')) } }

console.log('== parseAskUserArgs (Fase 2 v0.6.0) ==')
const good = mod.parseAskUserArgs({ question: '  ¿TypeScript o JS?  ', options: ['TypeScript', 'JavaScript', '  ', 42, 'TypeScript', 'Otra'] })
check('válido: ok', good.ok === true)
if (good.ok) {
  check('question recortada', good.request.question === '¿TypeScript o JS?')
  check('options: sin vacíos, sin no-strings, dedupe', JSON.stringify(good.request.options) === '["TypeScript","JavaScript","Otra"]')
}
const noQ = mod.parseAskUserArgs({ options: ['A'] })
check('sin question → error', noQ.ok === false && noQ.error.startsWith('ERROR:'))
const noArgs = mod.parseAskUserArgs(undefined)
check('sin args → error', noArgs.ok === false)
const emptyQ = mod.parseAskUserArgs({ question: '   ' })
check('question vacía → error', emptyQ.ok === false)
const many = mod.parseAskUserArgs({ question: 'q', options: ['1', '2', '3', '4', '5', '6', '7', '8'] })
check('tope de 6 opciones', many.ok === true && many.ok && many.request.options.length === 6)
const longQ = mod.parseAskUserArgs({ question: 'x'.repeat(3000), options: ['y'.repeat(500)] })
check('question truncada a 500', longQ.ok && longQ.ok && longQ.request.question.length === 500)
check('opción truncada a 200', longQ.ok && longQ.ok && longQ.request.options[0].length === 200)
const noOpts = mod.parseAskUserArgs({ question: 'q' })
check('sin options → array vacío válido (texto libre)', noOpts.ok === true && noOpts.ok && noOpts.request.options.length === 0)

console.log('== sanitizeUserAnswer ==')
check('texto libre se recorta', mod.sanitizeUserAnswer('  hola mundo  ') === 'hola mundo')
check('vacío → marcador', mod.sanitizeUserAnswer('   ') === '[El usuario no escribió respuesta]')
check('tope 2000 chars', mod.sanitizeUserAnswer('a'.repeat(5000)).length === 2000)
check('STOPPED_ANSWER no vacío', typeof mod.ASK_USER_STOPPED_ANSWER === 'string' && mod.ASK_USER_STOPPED_ANSWER.includes('detuvo'))

if (failures > 0) {
  console.error(`\n${failures} fallos`)
  process.exit(1)
}
console.log('\nTODO OK')
