import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const semver = await import(pathToFileURL(path.join(root, 'src', 'lib', 'agent', 'semver.ts')).href)
let failures = 0
function check(name, cond, detail) { if (cond) console.log('  OK  ' + name); else { failures++; console.error('  FAIL  ' + name + (detail ? ' - ' + detail : '')) } }

console.log('== compareSemVer ==')
check('1.0.1 > 1.0.0', semver.compareSemVer('1.0.1', '1.0.0') === 1)
check('1.0.0 < 1.0.1', semver.compareSemVer('1.0.0', '1.0.1') === -1)
check('1.0.0 == 1.0.0', semver.compareSemVer('1.0.0', '1.0.0') === 0)
check('patch: 1.0.2 > 1.0.1', semver.compareSemVer('1.0.2', '1.0.1') === 1)
check('minor: 1.1.0 > 1.0.9', semver.compareSemVer('1.1.0', '1.0.9') === 1)
check('major: 2.0.0 > 1.9.9', semver.compareSemVer('2.0.0', '1.9.9') === 1)
check('prefijo v: v1.0.1 > 1.0.0', semver.compareSemVer('v1.0.1', '1.0.0') === 1)
check('componentes ausentes: 1.0 == 1.0.0', semver.compareSemVer('1.0', '1.0.0') === 0)
check('sufijo beta: 1.0.1-beta == 1.0.1', semver.compareSemVer('1.0.1-beta', '1.0.1') === 0)
check('inválidas = iguales (fail-closed)', semver.compareSemVer('abc', 'x') === 0)
check('dos dígitos por componente', semver.compareSemVer('1.10.0', '1.9.9') === 1)

console.log('== isUpdateAvailable (caso real: ECC Suite) ==')
check('catálogo 1.0.1 vs instalado 1.0.0 → sí', semver.isUpdateAvailable('1.0.1', '1.0.0'))
check('iguales → no', !semver.isUpdateAvailable('1.0.0', '1.0.0'))
check('catálogo menor → no (no se baja de versión)', !semver.isUpdateAvailable('1.0.0', '1.0.1'))
check('salto de major → sí', semver.isUpdateAvailable('2.0.0', '1.5.0'))

if (failures > 0) {
  console.error(`\n${failures} fallos`)
  process.exit(1)
}
console.log('\nTODO OK')
