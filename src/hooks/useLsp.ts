import { isTauri } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { useEffect } from 'react'

import { applyLspMarkers } from '@/lib/lsp/markers'
import type { LspDiagnostic, LspServerStatus } from '@/stores/lspStore'
import { useLspStore } from '@/stores/lspStore'

/**
 * Suscripción a los eventos LSP del backend (v0.7.0, Fase 3):
 * - 'lsp-diagnostics' → store + markers de Monaco (si el archivo está abierto)
 * - 'lsp-status'      → estado del servidor (muerto → indicador discreto)
 * Montar UNA vez en App.
 */
export function useLspEvents(): void {
  useEffect(() => {
    if (!isTauri()) return
    let unlisteners: Array<UnlistenFn> = []

    const unlistenDiags = listen<{ path: string; diagnostics: LspDiagnostic[] }>(
      'lsp-diagnostics',
      (event) => {
        const { path, diagnostics } = event.payload
        useLspStore.getState().setDiagnostics(path, diagnostics)
        applyLspMarkers(path, diagnostics)
      },
    )
    const unlistenStatus = listen<{ language: string; status: string }>('lsp-status', (event) => {
      const { language, status } = event.payload
      const mapped: LspServerStatus = status === 'dead' ? 'dead' : 'ready'
      useLspStore.getState().setStatus(language, mapped)
    })

    void Promise.all([unlistenDiags, unlistenStatus]).then(([u1, u2]) => {
      unlisteners = [u1, u2]
    })

    return () => {
      for (const unlisten of unlisteners) unlisten()
    }
  }, [])
}
