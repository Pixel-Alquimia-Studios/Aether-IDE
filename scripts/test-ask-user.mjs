import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mod = await import(pathToFileURL(path.join(root, 'src', 'lib', 'agent', 'askUser.ts')).href)
let failures = 0
function check(name, cond, detail) { if (cond) console.log('  OK  ' + name); else { failures++; console.error('  FAIL  ' + name + (detail ? ' - ' + detail : '')) } }

console.log('== parseAskUserArgs: forma individual (retrocompat) ==')
const single = mod.parseAskUserArgs({ question: '  ¿TS o JS?  ', options: ['TypeScript', 'JavaScript', '  ', 42, 'TypeScript', 'Otra'] })
check('válido: ok', single.ok === true)
if (single.ok) {
  check('1 pregunta', single.request.questions.length === 1)
  check('question recortada', single.request.questions[0].question === '¿TS o JS?')
  check('options: sin vacíos, sin no-strings, dedupe', JSON.stringify(single.request.questions[0].options) === '["TypeScript","JavaScript","Otra"]')
}
const noQ = mod.parseAskUserArgs({ options: ['A'] })
check('sin question → error', noQ.ok === false && noQ.error.startsWith('ERROR:'))
const noArgs = mod.parseAskUserArgs(undefined)
check('sin args → error', noArgs.ok === false)
const emptyQ = mod.parseAskUserArgs({ question: '   ' })
check('question vacía → error', emptyQ.ok === false)

console.log('== parseAskUserArgs: forma multi (stepper) ==')
const multi = mod.parseAskUserArgs({
  questions: [
    { question: '¿Estilo visual?', options: ['Glassmorphism', 'Minimalista'] },
    { question: '¿Secciones de la página?', options: [] },
    'basura',
    { question: '¿Paleta?' },
  ],
})
check('válido: 3 preguntas (los ítems inválidos se saltan)', multi.ok === true && multi.ok && multi.request.questions.length === 3)
if (multi.ok) {
  check('pregunta 2 sin opciones (texto libre)', JSON.stringify(multi.request.questions[1].options) === '[]')
  check('orden preservado', multi.request.questions[2].question === '¿Paleta?')
}
const emptyMulti = mod.parseAskUserArgs({ questions: [] })
check('questions vacío → error', emptyMulti.ok === false)
const allInvalid = mod.parseAskUserArgs({ questions: [{ options: ['a'] }, 'x', null] })
check('questions sin ninguna válida → error', allInvalid.ok === false)
const bothForms = mod.parseAskUserArgs({ question: 'simple', questions: [{ question: 'multi 1' }, { question: 'multi 2' }] })
check('si llegan ambas, questions gana', bothForms.ok === true && bothForms.ok && bothForms.request.questions.length === 2 && bothForms.request.questions[0].question === 'multi 1')
const manyQ = mod.parseAskUserArgs({
  questions: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ question: `P${n}` })),
})
check('tope de 5 preguntas', manyQ.ok === true && manyQ.ok && manyQ.request.questions.length === 5)
const optsCap = mod.parseAskUserArgs({
  questions: [{ question: 'q', options: ['1', '2', '3', '4', '5', '6', '7', '8'] }],
})
check('tope de 6 opciones por pregunta', optsCap.ok && optsCap.ok && optsCap.request.questions[0].options.length === 6)
const longQ = mod.parseAskUserArgs({
  questions: [{ question: 'x'.repeat(3000), options: ['y'.repeat(500)] }],
})
check('question truncada a 500', longQ.ok && longQ.ok && longQ.request.questions[0].question.length === 500)
check('opción truncada a 200', longQ.ok && longQ.ok && longQ.request.questions[0].options[0].length === 200)
const noOptsMulti = mod.parseAskUserArgs({ questions: [{ question: 'solo texto libre' }] })
check('pregunta sin options → válida (texto libre)', noOptsMulti.ok === true && noOptsMulti.ok && noOptsMulti.request.questions[0].options.length === 0)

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
