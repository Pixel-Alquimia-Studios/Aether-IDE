// Test de regresión: verifica que rename_path se invoque con el payload correcto
// (incluyendo root) tal como espera el comando Rust.
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fileTreeNode = fs.readFileSync(path.join(root, 'src', 'components', 'explorer', 'FileTreeNode.tsx'), 'utf8')
const workspaceFs = fs.readFileSync(path.join(root, 'src', 'lib', 'workspace', 'fs.ts'), 'utf8')

let failures = 0
function check(name, cond, detail) {
  if (cond) console.log(`  OK  ${name}`)
  else {
    failures++
    console.error(`  FAIL  ${name}${detail ? ` - ${detail}` : ''}`)
  }
}

// 1. rename_path debe incluir root
const renameCallMatch = fileTreeNode.match(/invoke\('rename_path',\s*\{([^}]+)\}/)
check('rename_path se invoca con objeto de parámetros', !!renameCallMatch)
if (renameCallMatch) {
  const args = renameCallMatch[1]
  check('incluye oldPath', args.includes('oldPath:'))
  check('incluye newName', args.includes('newName:'))
  check('incluye root', args.includes('root:'))
}

// 2. delete_file también debe pasar root
const deleteFileCall = workspaceFs.match(/invoke\('delete_file',\s*\{([^}]+)\}/)
check('delete_file se invoca con objeto de parámetros', !!deleteFileCall)
if (deleteFileCall) {
  check('delete_file incluye root', deleteFileCall[1].includes('root:'))
}

console.log(failures === 0 ? '\nTODO OK' : `\n${failures} FALLOS`)
process.exit(failures === 0 ? 0 : 1)
