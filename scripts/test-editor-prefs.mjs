// Test de regresión de Apariencia + preferencias de editor (v0.7.1)
// Ejecución: node scripts/test-editor-prefs.mjs
//
// Custodia el CABLEADO de la Fase 1 (tema claro + preferencias):
//  1. Tokens semánticos y paleta .theme-light en index.css (sin tocar componentes)
//  2. Tema Monaco 'aether-light' registrado junto a 'aether-dark'
//  3. Preferencias en uiStore con validación de rangos + bootstrap localStorage
//  4. EditorView/InlineEditWidget/TerminalView SIN valores hardcodeados y
//     reactivos a uiStore.editorPrefs
//  5. Persistencia en session.json (frontend + struct Rust espejo)
//  6. Sección Apariencia en Ajustes con los 5 controles, i18n ×3 con paridad
//  7. Barrido: no quedan colores fijos (bg-white/, bg-black/, status Tailwind)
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

const cssSrc = read('src/index.css')
const themeSrc = read('src/lib/monaco/theme.ts')
const setupSrc = read('src/lib/monaco/setup.ts')
const appearanceSrc = read('src/lib/appearance.ts')
const uiSrc = read('src/stores/uiStore.ts')
const sessionTypesSrc = read('src/types/session.ts')
const sessionHookSrc = read('src/hooks/useSession.ts')
const rustSrc = read('src-tauri/src/commands.rs')
const editorViewSrc = read('src/components/editor/EditorView.tsx')
const inlineSrc = read('src/components/editor/InlineEditWidget.tsx')
const termSrc = read('src/components/terminal/TerminalView.tsx')
const settingsSrc = read('src/components/settings/SettingsView.tsx')
const i18nSrc = read('src/lib/i18n.ts')
const mainSrc = read('src/main.tsx')

// ============================================================
console.log('== 1. Tokens de tema y paleta clara (index.css) ==')
for (const token of [
  '--color-aether-hover',
  '--color-aether-hover-strong',
  '--color-aether-overlay',
  '--color-aether-overlay-strong',
  '--color-aether-text-strong',
  '--color-aether-danger',
  '--color-aether-warning',
  '--color-aether-success',
  '--color-aether-info',
  '--color-aether-accent-soft',
]) {
  check(`token ${token} declarado en @theme`, cssSrc.includes(`${token}:`))
}
check('bloque .theme-light redefine la paleta', /\.theme-light \{[\s\S]*?--color-aether-bg:[\s\S]*?\}/.test(cssSrc))
check('.theme-light mantiene acento violeta de marca', /\.theme-light \{[\s\S]*?--color-aether-accent: #7c3aed/.test(cssSrc))
check('color-scheme por tema (controles nativos)', cssSrc.includes('color-scheme: dark') && cssSrc.includes('color-scheme: light'))
check('gutter Git con variables por tema', cssSrc.includes('--gutter-added') && cssSrc.includes('--gutter-modified'))
check('scrollbar con variables por tema', cssSrc.includes('--aether-scrollbar'))
check('paleta hljs propia por tema (sin github-dark.css)', cssSrc.includes('--hljs-keyword') && cssSrc.includes('.hljs {'))

// ============================================================
console.log('== 2. Tema Monaco aether-light ==')
check("defineTheme('aether-light') registrado", themeSrc.includes("monaco.editor.defineTheme('aether-light'"))
check("defineTheme('aether-dark') sigue registrado", themeSrc.includes("monaco.editor.defineTheme('aether-dark'"))
check('defineAetherThemes registra ambos', /defineAetherThemes[\s\S]*?defineAetherDarkTheme\(monaco\)[\s\S]*?defineAetherLightTheme\(monaco\)/.test(themeSrc))
check('setup.ts llama a defineAetherThemes', setupSrc.includes('defineAetherThemes(monaco)'))
check("EditorView NO hardcodea theme='aether-dark'", !editorViewSrc.includes('theme="aether-dark"'))

// ============================================================
console.log('== 3. uiStore: EditorPrefs + validación + bootstrap ==')
check('EditorPrefs exportado con los 5 campos', /interface EditorPrefs \{[\s\S]*?theme:[\s\S]*?fontSize:[\s\S]*?wordWrap:[\s\S]*?minimap:[\s\S]*?tabSize:[\s\S]*?\}/.test(uiSrc))
check("SettingsSection incluye 'appearance'", /export type SettingsSection =[\s\S]*?'appearance'[\s\S]*?\}/.test(uiSrc))
check('defaults: dark, 13, sin wrap, minimap, tabSize 2', /EDITOR_PREFS_DEFAULTS[^}]*theme: 'dark'[\s\S]*?fontSize: 13[\s\S]*?wordWrap: false[\s\S]*?minimap: true[\s\S]*?tabSize: 2/.test(uiSrc))
check('clamp de fontSize con MIN/MAX', uiSrc.includes('Math.min(FONT_SIZE_MAX') && uiSrc.includes('Math.max(FONT_SIZE_MIN'))
check('tabSize validado contra lista cerrada', /TAB_SIZES\.includes\(parsed\.tabSize/.test(uiSrc))
check('bootstrap localStorage con try/catch', uiSrc.includes("localStorage.getItem(APPEARANCE_KEY)") && /function loadPersistedPrefs[\s\S]*?catch \{/.test(uiSrc))
check('persistPrefs escribe localStorage', /function persistPrefs[\s\S]*?localStorage\.setItem\(APPEARANCE_KEY/.test(uiSrc))
check('setEditorPrefs fusiona, persiste y aplica clase', /setEditorPrefs: \(patch\) =>[\s\S]*?persistPrefs\(next\)[\s\S]*?applyThemeClass\(next\.theme\)/.test(uiSrc))

// ============================================================
console.log('== 4. appearance.ts: helpers puros ==')
check("THEME_LIGHT_CLASS = 'theme-light'", appearanceSrc.includes("export const THEME_LIGHT_CLASS = 'theme-light'"))
check('monacoThemeFor mapea light→aether-light', appearanceSrc.includes("mode === 'light' ? 'aether-light' : 'aether-dark'"))
check('applyThemeClass alterna la clase en <html>', appearanceSrc.includes('document.documentElement.classList.toggle'))
check('xtermThemeFor con paletas dark y light', appearanceSrc.includes('XTERM_DARK') && appearanceSrc.includes('XTERM_LIGHT'))
check("appearance.ts NO importa stores (sin ciclos)", !appearanceSrc.includes("@/stores"))

// ============================================================
console.log('== 5. Consumidores reactivos (sin hardcodeos) ==')
check('EditorView usa monacoThemeFor(prefs.theme)', editorViewSrc.includes('theme={monacoThemeFor(editorPrefs.theme)}'))
check('EditorView sin fontSize fijo', !/fontSize: 13(?!\d)/.test(editorViewSrc) && !editorViewSrc.includes('fontSize: 12'))
check('EditorView usa editorPrefs.fontSize', editorViewSrc.includes('fontSize: editorPrefs.fontSize'))
check('EditorView usa editorPrefs.tabSize', editorViewSrc.includes('tabSize: editorPrefs.tabSize'))
check('EditorView usa editorPrefs.minimap', editorViewSrc.includes('minimap: { enabled: editorPrefs.minimap }'))
check('EditorView usa wordWrap condicional', editorViewSrc.includes("editorPrefs.wordWrap ? 'on' : 'off'"))
check('InlineEditWidget respeta tema y fuente', inlineSrc.includes('monacoThemeFor(editorPrefs.theme)') && inlineSrc.includes('fontSize: editorPrefs.fontSize'))
check('TerminalView crea xterm con xtermThemeFor', termSrc.includes('theme: xtermThemeFor(useUiStore.getState().editorPrefs.theme)'))
check('TerminalView se suscribe al cambio de tema', /useUiStore\.subscribe\(\(state, prev\) =>[\s\S]*?state\.editorPrefs\.theme !== prev\.editorPrefs\.theme[\s\S]*?term\.options\.theme = xtermThemeFor/.test(termSrc))

// ============================================================
console.log('== 6. Persistencia en sesión (frontend + Rust) ==')
check('SessionData incluye appearance?: EditorPrefs', sessionTypesSrc.includes('appearance?: EditorPrefs'))
check('buildSession persiste ui.editorPrefs', sessionHookSrc.includes('appearance: ui.editorPrefs'))
check('restore aplica session.appearance vía setEditorPrefs', /if \(session\.appearance\) \{[\s\S]*?setEditorPrefs\(session\.appearance\)/.test(sessionHookSrc))
check('Rust: campo appearance en SessionData con default', /pub appearance: Option<AppearancePrefs>,/.test(rustSrc))
check('Rust: struct AppearancePrefs espejo camelCase', /struct AppearancePrefs \{[\s\S]*?pub theme: String,[\s\S]*?pub font_size: u32,[\s\S]*?pub word_wrap: bool,[\s\S]*?pub minimap: bool,[\s\S]*?pub tab_size: u32/.test(rustSrc))
check('Rust: Default de AppearancePrefs con valores saneados', /impl Default for AppearancePrefs[\s\S]*?font_size: 13[\s\S]*?minimap: true[\s\S]*?tab_size: 2/.test(rustSrc))

// ============================================================
console.log('== 7. Sección Apariencia en Ajustes ==')
check('AppearanceSection definida', settingsSrc.includes('function AppearanceSection()'))
check("nav 🎨 con settings.appearance", settingsSrc.includes("🎨 {t('settings.appearance')}"))
check('rama del ternario renderiza AppearanceSection', /section === 'appearance' \? \([\s\S]{0,60}AppearanceSection \/>/.test(settingsSrc))
check('selector de tema dark/light', settingsSrc.includes("setPrefs({ theme: e.target.value as 'dark' | 'light' })"))
check('selector de tamaño de fuente', /setPrefs\(\{ fontSize: Number\(e\.target\.value\) \}\)/.test(settingsSrc))
check('toggles wordWrap y minimap', settingsSrc.includes('wordWrap: !prefs.wordWrap') && settingsSrc.includes('minimap: !prefs.minimap'))
check('selector de tabSize 2/4/8', /value="2"[\s\S]*?value="4"[\s\S]*?value="8"/.test(settingsSrc))
check('usa FONT_SIZE_MIN/MAX del store', settingsSrc.includes('FONT_SIZE_MIN') && settingsSrc.includes('FONT_SIZE_MAX'))

// ============================================================
console.log('== 8. i18n con paridad ×3 ==')
const KEYS = [
  'settings.appearance',
  'settings.theme',
  'settings.themeDark',
  'settings.themeLight',
  'settings.fontSize',
  'settings.wordWrap',
  'settings.minimap',
  'settings.tabSize',
  'settings.appearanceNote',
]
// Cada diccionario es un objeto distinto en i18n.ts; contamos ocurrencias
// de cada clave: deben ser EXACTAMENTE 3 (en, es, pt-BR)
for (const key of KEYS) {
  const count = i18nSrc.split(`'${key}':`).length - 1
  check(`'${key}' presente en los 3 diccionarios`, count === 3, `encontradas ${count}`)
}
check('main.tsx aplica el tema antes del primer pintado', mainSrc.includes('applyThemeClass(useUiStore.getState().editorPrefs.theme)') && mainSrc.indexOf('applyThemeClass(useUiStore') < mainSrc.indexOf('.render('))

// ============================================================
console.log('== 9. Barrido: sin colores fijos en la UI ==')
const UI_FILES = [
  'src/App.tsx',
  'src/components/layout/MenuBar.tsx',
  'src/components/layout/ActivityBar.tsx',
  'src/components/layout/Sidebar.tsx',
  'src/components/palette/CommandPalette.tsx',
  'src/components/explorer/FileTreeNode.tsx',
  'src/components/explorer/ExplorerContextMenu.tsx',
  'src/components/editor/EditorView.tsx',
  'src/components/editor/InlineEditWidget.tsx',
  'src/components/editor/ProblemsStrip.tsx',
  'src/components/editor/ImageViewer.tsx',
  'src/components/editor/HtmlPreview.tsx',
  'src/components/terminal/TerminalView.tsx',
  'src/components/terminal/TerminalSidebar.tsx',
  'src/components/git/GitView.tsx',
  'src/components/search/SearchView.tsx',
  'src/components/ai/ChatPanel.tsx',
  'src/components/ai/MarkdownRenderer.tsx',
  'src/components/ai/FindingsReport.tsx',
  'src/components/settings/SettingsView.tsx',
  'src/components/settings/TermsDialog.tsx',
  'src/components/updater/UpdateOverlay.tsx',
  'src/components/settings/AboutSection.tsx',
  'src/components/settings/FeedbackSection.tsx',
  'src/components/settings/PackagesSection.tsx',
  'src/components/extensions/ExtensionsView.tsx',
]
const FIXED_PATTERNS = [
  /bg-white\/\d/,
  /bg-white\/\[\d/,
  /bg-black\/\d/,
  /text-red-400/,
  /text-amber-300/,
  /text-amber-400/,
  /text-emerald-400/,
  /text-sky-400/,
  /text-violet-300/,
]
for (const rel of UI_FILES) {
  const p = path.join(root, rel)
  if (!fs.existsSync(p)) continue
  const src = fs.readFileSync(p, 'utf8')
  for (const pattern of FIXED_PATTERNS) {
    const found = src.match(pattern)
    check(`${path.basename(rel)} sin ${pattern}`, !found, found ? `→ ${found[0]}` : '')
  }
}

// ============================================================
console.log(failures === 0 ? '\n✅ TODO OK' : `\n❌ ${failures} fallo(s)`)
process.exit(failures === 0 ? 0 : 1)
