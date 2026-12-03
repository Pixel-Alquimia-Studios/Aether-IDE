import { create } from 'zustand'

// v0.5.0: 'settings' salió de SidebarView — Ajustes ahora es un PANEL
// FLOTANTE (settingsOpen), no una vista central que reemplaza al editor
export type SidebarView = 'explorer' | 'search' | 'ai' | 'git' | 'extensions'
/** Secciones internas del panel de Ajustes (vive aquí para navegación externa) */
export type SettingsSection =
  | 'general'
  | 'providers'
  | 'permissions'
  | 'packages'
  | 'feedback'
  | 'about'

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
}))
