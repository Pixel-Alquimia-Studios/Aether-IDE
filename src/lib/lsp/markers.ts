import { monaco } from '@/lib/monaco/setup'
import type { LspDiagnostic } from '@/stores/lspStore'

/**
 * Pinta los diagnostics LSP como markers de Monaco para UN archivo
 * (owner 'lsp'). El modelo solo existe si el archivo está abierto —
 * si no, no-op (los diagnostics viven en lspStore y se reaplican al
 * activar la pestaña).
 */

const SEVERITY: Record<string, number> = {
  error: 8, // monaco.MarkerSeverity.Error
  warning: 4, // monaco.MarkerSeverity.Warning
  info: 2, // monaco.MarkerSeverity.Info
  hint: 1, // monaco.MarkerSeverity.Hint
}

export function applyLspMarkers(path: string, diags: LspDiagnostic[]): void {
  const model = monaco.editor.getModel(monaco.Uri.parse(path))
  if (!model) return
  const markers = diags.map((d) => ({
    startLineNumber: d.line,
    startColumn: d.column,
    endLineNumber: d.line,
    endColumn: d.column + d.length,
    message: d.source ? `[${d.source}] ${d.message}` : d.message,
    severity: SEVERITY[d.severity] ?? 2,
    source: 'LSP',
  }))
  monaco.editor.setModelMarkers(model, 'lsp', markers)
}

export function clearLspMarkers(path: string): void {
  const model = monaco.editor.getModel(monaco.Uri.parse(path))
  if (!model) return
  monaco.editor.setModelMarkers(model, 'lsp', [])
}
