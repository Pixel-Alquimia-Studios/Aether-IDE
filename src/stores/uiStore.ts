import { create } from 'zustand'

import { applyThemeClass, type ThemeMode } from '@/lib/appearance'

// v0.5.0: 'settings' salió de SidebarView — Ajustes ahora es un PANEL
// FLOTANTE (settingsOpen), no una vista central que reemplaza al editor
export type SidebarView = 'explorer' | 'search' | 'ai' | 'git' | 'extensions'
/** Secciones internas del panel de Ajustes (vive aquí para navegación externa) */
export type SettingsSection =
  | 'general'
  | 'appearance'
  | 'providers'
  | 'permissions'
  | 'packages'
  | 'feedback'
  | 'about'

// ===== Preferencias de editor y apariencia (v0.7.1) =====
// Mismo patrón que autoSave: estado en uiStore + persistencia en session.json
// (useSession). El localStorage es SOLO bootstrap síncrono: evita el flash
// oscuro→claro entre el primer pintado y la carga de la sesión.

export interface EditorPrefs {
  /** Tema de la app y del editor (dark = por defecto, con paridad de marca) */
  theme: ThemeMode
  /** Tamaño de fuente de Monaco (px) */
  fontSize: number
  /** Ajuste de línea (word wrap) */
  wordWrap: boolean
  /** Minimapa de Monaco */
  minimap: boolean
  /** Ancho de tabulación (Monaco tabSize) */
  tabSize: number
}

export const EDITOR_PREFS_DEFAULTS: EditorPrefs = {
  theme: 'dark',
  fontSize: 13,
  wordWrap: false,
  minimap: true,
  tabSize: 2,
}

const APPEARANCE_KEY = 'aether-ide-appearance'

/** Límites validados también en test-editor-prefs.mjs */
export const FONT_SIZE_MIN = 11
export const FONT_SIZE_MAX = 20
const TAB_SIZES = [2, 4, 8]

/** Lee las prefs del localStorage (bootstrap síncrono) validando rangos —
 *  un valor corrupto o fuera de rango cae al default, nunca rompe el arranque */
function loadPersistedPrefs(): EditorPrefs {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY)
    if (!raw) return { ...EDITOR_PREFS_DEFAULTS }
    const parsed = JSON.parse(raw) as Partial<EditorPrefs>
    const theme: ThemeMode = parsed.theme === 'light' ? 'light' : 'dark'
    const fontSize =
      typeof parsed.fontSize === 'number' && Number.isFinite(parsed.fontSize)
        ? Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(parsed.fontSize)))
        : EDITOR_PREFS_DEFAULTS.fontSize
    const tabSize = TAB_SIZES.includes(parsed.tabSize as 2 | 4 | 8)
      ? (parsed.tabSize as number)
      : EDITOR_PREFS_DEFAULTS.tabSize
    return {
      theme,
      fontSize,
      wordWrap: typeof parsed.wordWrap === 'boolean' ? parsed.wordWrap : false,
      minimap: typeof parsed.minimap === 'boolean' ? parsed.minimap : true,
      tabSize,
    }
  } catch {
    return { ...EDITOR_PREFS_DEFAULTS }
  }
}

function persistPrefs(prefs: EditorPrefs): void {
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(prefs))
  } catch {
    // localStorage no disponible (modo privado): la sesión de Tauri igual persiste
  }
}

interface UiState {
  activeView: SidebarView
  sidebarVisible: boolean
  panelVisible: boolean
  paletteOpen: boolean
  /** Widget "Edit with prompt" (Ctrl+I) sobre el editor */
  inlineEditOpen: boolean
  /** Auto-guardado al editar (menú Archivo) */
  autoSave: boolean
  /** Menú desplegable abierto (null = cerrado) */
  openMenu: string | null
  /** Panel DERECHO del chat visible (se cierra con ✕ en su cabecera) */
  chatPanelVisible: boolean
  /** Diálogo de Términos y Privacidad abierto (reabrible desde Ajustes) */
  termsDialogOpen: boolean
  /** B-16 (v0.6.0): la sesión guardada estaba corrupta y fue cuarentenada —
   *  feedback visible en un banner en vez de un arranque silencioso */
  sessionQuarantined: boolean
  /** Sección activa de Ajustes (el chat puede abrir Ajustes en proveedores) */
  settingsSection: SettingsSection
  /** Ajustes como PANEL FLOTANTE sobre el editor (v0.5.0) */
  settingsOpen: boolean
  /**
   * Menú contextual del Explorador (v0.5.1): nodo bajo el clic derecho y
   * posición del cursor. `null` = cerrado. La confirmación de borrado vive
   * dentro del propio menú.
   */
  explorerMenu: { path: string; name: string; isDir: boolean; x: number; y: number } | null
  /** Nodo en RENOMBRADO inline (v0.5.1): input sobre la fila del árbol */
  renamingNode: { path: string; name: string; isDir: boolean } | null
  /** Preferencias de apariencia/editor (v0.7.1) — aplicadas en vivo por los consumidores */
  editorPrefs: EditorPrefs

  setActiveView: (view: SidebarView) => void
  showView: (view: SidebarView) => void
  toggleSidebar: () => void
  togglePanel: () => void
  /** Abre el panel de terminal (Ctrl+J con cero terminales, Lote B) */
  showPanel: () => void
  setPaletteOpen: (open: boolean) => void
  setInlineEditOpen: (open: boolean) => void
  toggleAutoSave: () => void
  setOpenMenu: (menu: string | null) => void
  setChatPanelVisible: (open: boolean) => void
  setTermsDialogOpen: (open: boolean) => void
  /** Abre Ajustes (panel flotante) en la sección indicada (botón 401/403 del chat) */
  openSettings: (section?: SettingsSection) => void
  setSettingsSection: (section: SettingsSection) => void
  setSettingsOpen: (open: boolean) => void
  setExplorerMenu: (menu: { path: string; name: string; isDir: boolean; x: number; y: number } | null) => void
  setRenamingNode: (node: { path: string; name: string; isDir: boolean } | null) => void
  /** Fusiona preferencias de apariencia/editor, persiste y aplica el tema (v0.7.1) */
  setEditorPrefs: (patch: Partial<EditorPrefs>) => void
}

export const useUiStore = create<UiState>()((set) => ({
  activeView: 'explorer',
  sidebarVisible: true,
  panelVisible: false,
  paletteOpen: false,
  inlineEditOpen: false,
  autoSave: false,
  openMenu: null,
  chatPanelVisible: true,
  termsDialogOpen: false,
  sessionQuarantined: false,
  settingsSection: 'general',
  settingsOpen: false,
  explorerMenu: null,
  renamingNode: null,
  editorPrefs: loadPersistedPrefs(),

  // Si se pulsa el icono de la vista ya activa, colapsa la sidebar (comportamiento VS Code)
  setActiveView: (view) =>
    set((state) =>
      state.activeView === view
        ? { sidebarVisible: !state.sidebarVisible }
        : { activeView: view, sidebarVisible: true },
    ),
  // Muestra una vista concreta sin el comportamiento toggle del ActivityBar
  showView: (view) => set({ activeView: view, sidebarVisible: true }),
  toggleSidebar: () => set((state) => ({ sidebarVisible: !state.sidebarVisible })),
  togglePanel: () => set((state) => ({ panelVisible: !state.panelVisible })),
  showPanel: () => set({ panelVisible: true }),
  setPaletteOpen: (open) => set({ paletteOpen: open }),
  setInlineEditOpen: (open) => set({ inlineEditOpen: open }),
  toggleAutoSave: () => set((state) => ({ autoSave: !state.autoSave })),
  setOpenMenu: (menu) => set({ openMenu: menu }),
  setChatPanelVisible: (open) => set({ chatPanelVisible: open }),
  setTermsDialogOpen: (open) => set({ termsDialogOpen: open }),
  openSettings: (section) =>
    set({ settingsOpen: true, settingsSection: section ?? 'general' }),
  setSettingsSection: (section) => set({ settingsSection: section }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setExplorerMenu: (menu) => set({ explorerMenu: menu }),
  setRenamingNode: (node) => set({ renamingNode: node }),
  // v0.7.1: fusión + persistencia inmediata. La clase de tema se aplica aquí
  // (respuesta visual al instante) y también al restaurar la sesión; el tema
  // de MONACO lo cambia el prop `theme` de <Editor /> y xterm se suscribe al
  // store (TerminalView) — el store no toca instancias ajenas.
  setEditorPrefs: (patch) =>
    set((state) => {
      const next = { ...state.editorPrefs, ...patch }
      persistPrefs(next)
      applyThemeClass(next.theme)
      return { editorPrefs: next }
    }),
}))
