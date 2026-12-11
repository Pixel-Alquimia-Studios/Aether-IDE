import { invoke } from '@tauri-apps/api/core'

import type { LspDiagnostic, LspServerStatus } from '@/stores/lspStore'
import { useLspStore } from '@/stores/lspStore'

/**
 * Cliente frontend del LSP (v0.7.0, Fase 3): detección de lenguaje por
 * extensión + wrappers de los comandos Rust. Los fallos se traducen a
 * estado 'unavailable' en el store (indicador discreto, sin errores
 * invasivos) — la Fase 3 NO auto-descarga servidores.
 */

interface LspTarget {
  language: string
  languageId: string
}

const EXT_TO_LSP: Record<string, LspTarget> = {
  ts: { language: 'typescript', languageId: 'typescript' },
  tsx: { language: 'typescript', languageId: 'typescriptreact' },
  js: { language: 'typescript', languageId: 'javascript' },
  jsx: { language: 'typescript', languageId: 'javascriptreact' },
  mjs: { language: 'typescript', languageId: 'javascript' },
  cjs: { language: 'typescript', languageId: 'javascript' },
  rs: { language: 'rust', languageId: 'rust' },
  py: { language: 'python', languageId: 'python' },
  go: { language: 'go', languageId: 'go' },
}

/** ¿Hay servidor LSP configurado para esta ruta? (por extensión) */
export function lspTargetForPath(path: string): LspTarget | null {
  const ext = path.includes('.') ? (path.split('.').pop() ?? '').toLowerCase() : ''
  return EXT_TO_LSP[ext] ?? null
}

function markUnavailable(language: string, error?: string): void {
  useLspStore.getState().setStatus(language, 'unavailable', error)
}

/** Arranca el servidor del lenguaje (no-op si ya corre; falla suave) */
export async function lspEnsureStarted(path: string): Promise<void> {
  const target = lspTargetForPath(path)
  if (!target) return
  try {
    await invoke('lsp_start', { language: target.language })
    useLspStore.getState().setStatus(target.language, 'ready')
  } catch (e) {
    // El MENSAJE (p. ej. "rust-analyzer requiere Cargo.toml…") llega al
    // indicador discreto de la barra de estado / tira de problemas
    markUnavailable(target.language, e instanceof Error ? e.message : String(e))
  }
}

/** textDocument/didOpen — al abrir un archivo soportado */
export async function lspOpenFile(path: string, text: string): Promise<void> {
  const target = lspTargetForPath(path)
  if (!target) return
  await lspEnsureStarted(path)
  try {
    await invoke('lsp_did_open', {
      language: target.language,
      path,
      text,
      languageId: target.languageId,
    })
  } catch {
    markUnavailable(target.language)
  }
}

/** textDocument/didChange — texto completo, debounced por el caller */
export async function lspChangeFile(path: string, text: string, version: number): Promise<void> {
  const target = lspTargetForPath(path)
  if (!target) return
  try {
    await invoke('lsp_did_change', { language: target.language, path, text, version })
  } catch {
    markUnavailable(target.language)
  }
}

/** textDocument/didClose — limpia diagnostics del archivo */
export async function lspCloseFile(path: string): Promise<void> {
  const target = lspTargetForPath(path)
  if (!target) return
  try {
    await invoke('lsp_did_close', { language: target.language, path })
    useLspStore.getState().clearPath(path)
  } catch {
    markUnavailable(target.language)
  }
}

/** Diagnostics actuales (para la herramienta get_diagnostics del agente) */
export async function lspDiagnostics(path: string): Promise<LspDiagnostic[]> {
  const target = lspTargetForPath(path)
  if (!target) return []
  try {
    return await invoke<LspDiagnostic[]>('lsp_diagnostics', { language: target.language, path })
  } catch {
    return []
  }
}

/** Estado del servidor para una ruta (indicador discreto de la barra) */
export function lspStatusForPath(path: string): LspServerStatus | null {
  const target = lspTargetForPath(path)
  if (!target) return null
  return useLspStore.getState().serverStatus[target.language] ?? null
}
