import { useT } from '@/lib/i18n'
import { getEditorInstance } from '@/lib/monaco/editorRef'
import { lspStatusForPath, lspTargetForPath } from '@/lib/lsp/lsp'
import type { LspDiagnostic } from '@/stores/lspStore'
import { useLspStore } from '@/stores/lspStore'

const SEVERITY_STYLE: Record<string, { icon: string; className: string }> = {
  error: { icon: '✕', className: 'text-aether-danger' },
  warning: { icon: '⚠', className: 'text-aether-warning' },
  info: { icon: 'ℹ', className: 'text-aether-info' },
  hint: { icon: '💡', className: 'text-aether-text-dim' },
}

/**
 * Tira compacta de PROBLEMAS LSP (v0.7.0, Fase 3) bajo la barra de tabs:
 * diagnostics del archivo ACTIVO con salto a línea/columna. Si el lenguaje
 * no tiene servidor instalado muestra un indicador discreto (sin errores
 * invasivos) — la Fase 3 no auto-descarga servidores.
 */
export function ProblemsStrip({ path }: { path: string | null }) {
  const t = useT()
  const diags = useLspStore((s) => (path ? s.diagnosticsByPath[path] : undefined))
  const serverError = useLspStore((s) => (path ? s.serverError[lspTargetForPath(path)?.language ?? ''] : undefined))
  const status = path ? lspStatusForPath(path) : null

  if (!path) return null
  const target = lspTargetForPath(path)
  if (!target) return null // lenguajes sin LSP configurado: nada que mostrar

  // Servidor no disponible (no instalado / sin Cargo.toml / murió):
  // indicador discreto con el MOTIVO exacto
  if (status === 'unavailable' || status === 'dead') {
    return (
      <div className="flex items-center gap-2 border-b border-aether-border bg-aether-surface px-3 py-1 text-[11px] text-aether-text-dim">
        <span
          title={serverError || t('problems.noServerTitle')}
          className="truncate"
        >
          ⚙️{' '}
          {serverError || t('problems.noServer').replace('{language}', target.language)}
        </span>
      </div>
    )
  }

  const list = diags ?? []
  if (list.length === 0) return null

  const jumpTo = (d: LspDiagnostic): void => {
    const editor = getEditorInstance()
    if (!editor) return
    editor.revealLineInCenter(d.line)
    editor.setPosition({ lineNumber: d.line, column: d.column })
    editor.focus()
  }

  return (
    <div className="max-h-32 overflow-y-auto border-b border-aether-border bg-aether-surface/80">
      <p className="px-3 pt-1 text-[10px] font-semibold uppercase tracking-wider text-aether-text-dim">
        {t('problems.title')} ({list.length})
      </p>
      {list.slice(0, 50).map((d, i) => {
        const style = SEVERITY_STYLE[d.severity] ?? SEVERITY_STYLE.info
        return (
          <button
            key={`${d.line}-${d.column}-${i}`}
            onClick={() => jumpTo(d)}
            className="flex w-full items-start gap-2 px-3 py-0.5 text-left text-[11px] hover:bg-aether-hover"
            title={`${d.path} — ${d.message}`}
          >
            <span className={`shrink-0 font-mono ${style.className}`}>{style.icon}</span>
            <span className="truncate text-aether-text">
              <span className="mr-1.5 text-aether-text-dim">{d.line}:</span>
              {d.message}
              {d.source && <span className="ml-1 text-aether-text-dim">({d.source})</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}
