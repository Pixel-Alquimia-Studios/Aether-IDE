// Test de regresión del sistema de iconos Material (v0.5.0, Paso 3)
// Ejecución: node scripts/test-material-icons.mjs
//
// Cubre:
//  1. parseIconTheme (puro): mappings v5 + schema clásico, resolución ../,
//     definiciones sin iconPath, theme sin SVGs → null
//  2. Getters: prioridad fileName > extensión, icono genérico (top-level
//     "file"), carpetas cerrada/expandida top-level y fallbacks legacy
//     (caches del parser v3 sin los campos nuevos)
//  3. Flujo del store con fetch MOCKEADO: load() inicial, refreshIfStale
//     NO re-descarga si la versión coincide, SÍ la re-descarga si cambió,
//     sin red conserva el cache, load() sin force es no-op con cache
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { zipSync } = require('fflate')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const vsx = await import(pathToFileURL(path.join(root, 'src', 'lib', 'vsx', 'materialIcons.ts')).href)
const { parseIconTheme, getMaterialFileIcon, getMaterialFolderIcon, svgToDataUrl, useVsxStore } = vsx

let failures = 0
function check(name, cond, detail) {
  if (cond) console.log(`  OK  ${name}`)
  else {
    failures++
    console.error(`  FAIL  ${name}${detail ? ` - ${detail}` : ''}`)
  }
}

const SVG_A = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M1 1h14v14H1z" fill="#abc"/></svg>'
const SVG_FOLDER = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M1 3h14v10H1z" fill="#def"/></svg>'
const SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M1 5h14v8H1z" fill="#fgh"/></svg>'
const SVG_GENERIC = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M3 1h7l3 3v11H3z" fill="#aaa"/></svg>'

// ============================================================
console.log('== 1. parseIconTheme (puro, fixture sintético) ==')
// Estructura real del VSIX: theme JSON en dist/, iconos UN NIVEL ARRIBA
// (extension/icons/) — por eso los iconPath usan ../
const FILES = {
  'extension/dist/theme.json': new TextEncoder().encode('{}'),
  'extension/icons/a.svg': new TextEncoder().encode(SVG_A),
  'extension/icons/folder.svg': new TextEncoder().encode(SVG_FOLDER),
  'extension/icons/folder-open.svg': new TextEncoder().encode(SVG_OPEN),
  'extension/icons/generic.svg': new TextEncoder().encode(SVG_GENERIC),
}
const THEME_V5 = {
  iconDefinitions: {
    file: { iconPath: '../icons/generic.svg' },
    folder: { iconPath: '../icons/folder.svg' },
    'folder-open': { iconPath: '../icons/folder-open.svg' },
    tsicon: { iconPath: '../icons/a.svg' },
    sinIconPath: {},
  },
  file: 'file',
  folder: 'folder',
  folderExpanded: 'folder-open',
  fileExtensions: { ts: 'tsicon' },
  fileNames: { 'especial.ts': 'tsicon' },
  folderNames: { src: 'tsicon' },
  folderNamesExpanded: { src: 'folder-open' },
}
const parsed = parseIconTheme('1.0.0', 'extension/dist/theme.json', THEME_V5, FILES)
check('resuelve ../icons desde el JSON', parsed?.icons['tsicon'] === SVG_A)
check('iconDefinitions sin iconPath se saltan', parsed && !('sinIconPath' in parsed.icons))
check('claves top-level capturadas (file/folder/folderExpanded)', parsed?.fileIcon === 'file' && parsed?.folderIcon === 'folder' && parsed?.folderExpandedIcon === 'folder-open')
check('mappings v5 intactos', parsed?.fileExtensions['ts'] === 'tsicon' && parsed?.folderNamesExpanded['src'] === 'folder-open')

// Schema clásico de VS Code: file/folder como OBJETOS de mappings
const THEME_CLASSIC = {
  iconDefinitions: { ricon: { iconPath: '../icons/a.svg' } },
  file: { fileExtensions: { rs: 'ricon' }, fileNames: { makefile: 'ricon' } },
  folder: { folderNames: { crates: 'ricon' } },
}
const classic = parseIconTheme('0.9', 'extension/dist/theme.json', THEME_CLASSIC, FILES)
check('schema clásico: fileExtensions desde file objeto', classic?.fileExtensions['rs'] === 'ricon')
check('schema clásico: fileNames y folderNames', classic?.fileNames['makefile'] === 'ricon' && classic?.folderNames['crates'] === 'ricon')
check('schema clásico: sin definiciones top-level', classic?.fileIcon === undefined && classic?.folderIcon === undefined)

const empty = parseIconTheme('1.0.0', 'extension/dist/theme.json', { iconDefinitions: { x: {} } }, FILES)
check('theme sin SVGs → null', empty === null)

// ============================================================
console.log('== 2. Getters (prioridad, genérico, legacy) ==')
check('svgToDataUrl escapa # del fill', svgToDataUrl(SVG_A).includes('%23abc'))
check('svgToDataUrl cachea por contenido', svgToDataUrl(SVG_A) === svgToDataUrl(SVG_A))

check('fileName gana a la extensión', getMaterialFileIcon('especial.ts', parsed) === SVG_A)
check('extensión mapea', getMaterialFileIcon('app.ts', parsed) === SVG_A)
check('archivo sin mapping → icono GENÉRICO (top-level file)', getMaterialFileIcon('raro.xyz', parsed) === SVG_GENERIC)
check('sin theme → null (fallback glyph)', getMaterialFileIcon('app.ts', null) === null)

check('carpeta con nombre (cerrada) usa folderNames', getMaterialFolderIcon('src', false, parsed) === SVG_A)
check('carpeta expandida usa folderNamesExpanded', getMaterialFolderIcon('src', true, parsed) === SVG_OPEN)
check('carpeta sin nombre → top-level folder', getMaterialFolderIcon('desconocida', false, parsed) === SVG_FOLDER)
check('carpeta sin nombre expandida → top-level folderExpanded', getMaterialFolderIcon('desconocida', true, parsed) === SVG_OPEN)

// Cache VIEJO (parser v3): sin fileIcon/folderIcon/folderExpandedIcon
const LEGACY = {
  version: '0.8',
  icons: { _folder: SVG_FOLDER, 'folder-open': SVG_OPEN, file: SVG_GENERIC },
  fileExtensions: { ts: '_folder' },
  fileNames: {},
  folderNames: {},
  folderNamesExpanded: {},
}
check('legacy: carpeta cerrada via _folder', getMaterialFolderIcon('x', false, LEGACY) === SVG_FOLDER)
check('legacy: carpeta expandida via folder-open', getMaterialFolderIcon('x', true, LEGACY) === SVG_OPEN)
check('legacy: archivo sin mapping → null (sin campo fileIcon)', getMaterialFileIcon('y.xyz', LEGACY) === null)

// ============================================================
console.log('== 3. Store con fetch mockeado (load + refreshIfStale) ==')
const enc = new TextEncoder()
const zipBytes = zipSync({
  'extension/package.json': enc.encode(JSON.stringify({ contributes: { iconThemes: [{ path: './dist/theme.json' }] } })),
  'extension/dist/theme.json': enc.encode(JSON.stringify(THEME_V5)),
  'extension/icons/a.svg': enc.encode(SVG_A),
  'extension/icons/folder.svg': enc.encode(SVG_FOLDER),
  'extension/icons/folder-open.svg': enc.encode(SVG_OPEN),
  'extension/icons/generic.svg': enc.encode(SVG_GENERIC),
})
let vsixFetches = 0
let latestVersion = '1.0.0'
let offline = false
const realFetch = globalThis.fetch
globalThis.fetch = async (url) => {
  if (offline) throw new Error('sin red (mock)')
  const u = String(url)
  if (u.includes('/api/PKief/material-icon-theme')) {
    return { ok: true, json: async () => ({ version: latestVersion, files: { download: 'https://mock.test/vsix' } }) }
  }
  if (u === 'https://mock.test/vsix') {
    vsixFetches++
    return { ok: true, arrayBuffer: async () => zipBytes.buffer }
  }
  return { ok: false, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }
}

const store = useVsxStore
try {
  store.getState().uninstall() // parte sin cache (Node sin localStorage persistente)
  check('estado inicial sin data', store.getState().data === null)

  await store.getState().load()
  check('load() inicial instala y parsea', store.getState().data?.version === '1.0.0')
  check('load() puebla claves top-level', store.getState().data?.folderIcon === 'folder')
  const fetchesAfterLoad = vsixFetches

  await store.getState().refreshIfStale()
  check('misma versión → NO re-descarga el VSIX', vsixFetches === fetchesAfterLoad && store.getState().data?.version === '1.0.0')

  latestVersion = '2.0.0'
  await store.getState().refreshIfStale()
  check('versión nueva publicada → re-descarga silenciosa', vsixFetches === fetchesAfterLoad + 1 && store.getState().data?.version === '2.0.0')

  offline = true
  latestVersion = '3.0.0'
  await store.getState().refreshIfStale()
  check('sin red → el cache se conserva', store.getState().data?.version === '2.0.0')
  offline = false

  // Migración de schema: cache del parser v3 (sin claves top-level) se
  // reconstruye UNA VEZ aunque la versión publicada sea la misma
  latestVersion = '0.8'
  store.setState({ data: { ...LEGACY, version: '0.8' }, error: null })
  const fetchesBeforeMigration = vsixFetches
  await store.getState().refreshIfStale()
  check('cache v3 + misma versión → migración de schema', vsixFetches === fetchesBeforeMigration + 1 && store.getState().data?.folderIcon === 'folder')
  const fetchesAfterMigration = vsixFetches
  await store.getState().refreshIfStale()
  check('cache ya v4 + misma versión → NO re-descarga (migración única)', vsixFetches === fetchesAfterMigration)

  await store.getState().load()
  check('load() sin force con cache → no-op', vsixFetches === fetchesAfterMigration && store.getState().data?.version === '0.8')
} finally {
  globalThis.fetch = realFetch
  store.getState().uninstall()
}

console.log(failures === 0 ? '\nTODO OK' : `\n${failures} FALLOS`)
process.exit(failures === 0 ? 0 : 1)
