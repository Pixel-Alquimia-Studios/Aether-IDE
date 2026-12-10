import { create } from 'zustand'

/**
 * Estado LSP (v0.7.0, Fase 3): diagnostics por archivo + estado de los
 * servidores por lenguaje. Los diagnostics llegan por el evento Tauri
 * 'lsp-diagnostics' (el backend Rust parsea publishDiagnostics).
 */

export type LspSeverity = 'error' | 'warning' | 'info' | 'hint'

export interface LspDiagnostic {
  line: number // 1-based
  column: number // 1-based
  length: number
  severity: LspSeverity
  message: string
  source?: string
  path: string
}

export type LspServerStatus = 'starting' | 'ready' | 'unavailable' | 'dead'

interface LspState {
  /** Ruta normalizada (misma forma que el tab id) → diagnostics */
  diagnosticsByPath: Record<string, LspDiagnostic[]>
  /** Lenguaje → estado del servidor (para el indicador discreto) */
  serverStatus: Record<string, LspServerStatus>
  setDiagnostics: (path: string, diags: LspDiagnostic[]) => void
  clearPath: (path: string) => void
  clearAll: () => void
  setStatus: (language: string, status: LspServerStatus) => void
}

export const useLspStore = create<LspState>()((set) => ({
  diagnosticsByPath: {},
  serverStatus: {},

  setDiagnostics: (path, diags) =>
    set((state) => ({
      diagnosticsByPath: { ...state.diagnosticsByPath, [path]: diags },
    })),
  clearPath: (path) =>
    set((state) => {
      const next = { ...state.diagnosticsByPath }
      delete next[path]
      return { diagnosticsByPath: next }
    }),
  clearAll: () => set({ diagnosticsByPath: {}, serverStatus: {} }),
  setStatus: (language, status) =>
    set((state) => ({
      serverStatus: { ...state.serverStatus, [language]: status },
    })),
}))
