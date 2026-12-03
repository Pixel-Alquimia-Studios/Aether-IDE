// Test de regresión de la sección Paquetes + skills lazy (v0.5.0, Paso 8)
// Ejecución: node scripts/test-packages-ui.mjs
//
// Los detalles criptográficos (firma minisign, sha256, límites de zip) los
// cubren los tests de cargo (commands_packages::tests); aquí se custodia el
// CABLEADO:
//  1. Sección Paquetes en Ajustes con catálogo firmado y estados
//  2. Instalación bloqueada si el catálogo NO está verificado
//  3. Skills lazy: search_skills/read_skill SOLO viajan al modelo con
//     ≥1 paquete instalado (0 tokens extra con cero paquetes)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

let failures = 0
function check(name, cond, detail) {
  if (cond) console.log(`  OK  ${name}`)
  else {
    failures++
    console.error(`  FAIL  ${name}${detail ? ` - ${detail}` : ''}`)
  }
}

const uiSrc = read('src/stores/uiStore.ts')
const sectionSrc = read('src/components/settings/PackagesSection.tsx')
const settingsSrc = read('src/components/settings/SettingsView.tsx')
const storeSrc = read('src/stores/packagesStore.ts')
const pkgLibSrc = read('src/lib/agent/packages.ts')
const toolsSrc = read('src/lib/agent/tools.ts')
const agentSrc = read('src/stores/agentStore.ts')
const rustSrc = read('src-tauri/src/commands_packages.rs')
const i18nSrc = read('src/lib/i18n.ts')
const skillSearchSrc = read('src/lib/agent/skillSearch.ts')

// ============================================================
console.log('== 1. Sección Paquetes en Ajustes ==')
// El tipo puede estar formateado en una o varias líneas (CRLF): se acota
// por anclas en vez de regex de línea en blanco
const typeStart = uiSrc.indexOf('export type SettingsSection =')
const typeEnd = uiSrc.indexOf('interface UiState')
const settingsSectionType =
  typeStart >= 0 && typeEnd > typeStart ? uiSrc.slice(typeStart, typeEnd) : ''
check(
  "'packages' en SettingsSection (v0.6.0 añade 'feedback')",
  settingsSectionType.includes("'packages'") &&
    settingsSectionType.includes("'general'") &&
    settingsSectionType.includes("'feedback'"),
)
check('PackagesSection existe y usa el store', sectionSrc.includes('usePackagesStore'))
check('nav 📦 en SettingsView', settingsSrc.includes("📦 {t('settings.packages')}"))
check('rama del ternario renderiza PackagesSection', /section === 'packages' \? \([\s\S]{0,60}PackagesSection \/>/.test(settingsSrc))
check('escucha eventos packages-progress', sectionSrc.includes("'packages-progress'"))

// ============================================================
console.log('== 2. Catálogo firmado: verificación obligatoria ==')
check('refreshCatalog llama al comando Rust que verifica', storeSrc.includes("invoke<CatalogEntry[]>('packages_catalog_refresh')"))
check('fallo de firma → estado error (bloqueado)', storeSrc.includes("catalogStatus: 'error'"))
check('catálogo con error NO se borra (se conserva el anterior verificado)', !storeSrc.includes('set({ catalog: [], catalogStatus'))
check(
  'Rust: verificación minisign ANTES de cargar el store (helper verify_catalog_signature)',
  /pk\.verify\(index_bytes, &signature, false\)/.test(rustSrc) &&
    /verify_catalog_signature\(&index_bytes, &sig_bytes\)\?;[\s\S]{0,900}set_catalog/.test(rustSrc),
)
check('Rust: pubkey embebida (no es la del actualizador)', rustSrc.includes('PACKAGES_PUBKEY') && !rustSrc.includes('dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDY5OTE5QTExNDkwMzk5MTkK'))
check('Rust: sanity de ids y sha256 en las entradas', /validate_package_id\(&entry\.id\)/.test(rustSrc) && rustSrc.includes("entry.sha256.len() != 64"))

// ============================================================
console.log('== 3. Tarjetas: descarga con progreso + instalado + desinstalar ==')
check('botón verde de descarga', sectionSrc.includes('from-emerald-600 to-emerald-500'))
check('barra de progreso con pct real', sectionSrc.includes('busyState.pct'))
check('estado instalado con ✔', sectionSrc.includes("t('packages.installed')"))
check('desinstalar disponible', sectionSrc.includes("t('packages.uninstall')"))
check('peso formateado (KB/MB)', sectionSrc.includes('formatBytes'))

// ============================================================
console.log('== 4. Skills lazy: inyección condicional (ahorro de contexto) ==')
check('SKILL_TOOL_NAMES exportado (search_skills + read_skill)', /SKILL_TOOL_NAMES = new Set\(\['search_skills', 'read_skill'\]\)/.test(toolsSrc))
check('agentStore inyecta SOLO con ≥1 paquete', /getInstalledPackages\(\)\.length > 0/.test(agentSrc))
check('la condición excluye las tools lazy sin paquetes', /!SKILL_TOOL_NAMES\.has\(t\.name\) \|\| getInstalledPackages\(\)\.length > 0/.test(agentSrc))
check('los subagentes NUNCA reciben skills lazy', /subagent[\s\S]{0,120}subagentTools\.has\(t\.name\)/.test(agentSrc) && !agentSrc.includes('has(t.name) || hasPackages'))
check('packages.ts indexa skills SOLO por metadatos (sin cuerpo al prompt)', pkgLibSrc.includes('skillIndexCache') && pkgLibSrc.includes('getPackageSkillIndex'))
check('skillSearch: BM25 sobre metadatos', skillSearchSrc.includes('idf') && skillSearchSrc.includes('K1'))
check('read_skill resuelve por nombre exacto o prefijo único', skillSearchSrc.includes('findSkillExact'))

// ============================================================
console.log('== 5. read_skill: contenido numerado y marcado como dato ==')
check('read_skill lee vía Rust contenido (packages_read_file)', toolsSrc.includes("invoke<string>('packages_read_file'"))
check('contenido numerado (numberLines)', /case 'read_skill':[\s\S]{0,900}numberLines\(/.test(toolsSrc))
check('envuelto en marcador de dato no confiable', /case 'read_skill':[\s\S]{0,1100}wrapWebContent\(\s*`source="read_skill"/.test(toolsSrc))

// ============================================================
console.log('== 6. i18n ES/EN ==')
for (const key of [
  "'settings.packages': 'Packages'",
  "'settings.packages': 'Paquetes'",
  "'packages.download': 'Download'",
  "'packages.download': 'Descargar'",
  "'packages.installed': 'Installed'",
  "'packages.installed': 'Instalado'",
  "'packages.uninstall': 'Uninstall'",
  "'packages.uninstall': 'Desinstalar'",
  "'packages.catalogError': 'Catalog UNVERIFIED",
  "'packages.catalogError': 'Catálogo SIN VERIFICAR",
]) {
  check(`i18n ${key.slice(0, 30)}…`, i18nSrc.includes(key))
}

console.log(failures === 0 ? '\nTODO OK' : `\n${failures} FALLOS`)
process.exit(failures === 0 ? 0 : 1)
