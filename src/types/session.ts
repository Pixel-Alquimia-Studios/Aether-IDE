import type { EditorPrefs } from '@/stores/uiStore'
import type { ModelInfo } from '@/types/ai'

export interface SessionData {
  rootPath: string | null
  openTabs: string[]
  activeTab: string | null
  expandedDirs: string[]
  activeView: string
  sidebarVisible: boolean
  selectedProvider: string | null
  selectedModel: string | null
  fetchedModels: Record<string, ModelInfo[]>
  /** Chat activo: se restaura al iniciar (sobrevive reloads de HMR) */
  activeChatId: string | null
  autoSave: boolean
  /** Modo del panel: 'chat' | 'agent' — se restaura con el chat activo */
  agentMode: string | null
  /** Terminal abierta al cerrar (Parte 3: spawn diferido de la PTY) */
  panelVisible?: boolean
  /** URL base del proveedor personalizado (se re-valida en Rust al usar) */
  customBaseUrl?: string | null
  /** Preferencias de apariencia/editor (v0.7.1): fuente de verdad canónica —
   *  el localStorage solo es bootstrap síncrono anti-flash */
  appearance?: EditorPrefs
}
