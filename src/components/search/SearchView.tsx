import { useEffect, useRef, useState } from 'react'

import { invoke } from '@tauri-apps/api/core'
import { useT } from '@/lib/i18n'
import { useAgentStore } from '@/stores/agentStore'
import { useEditorStore } from '@/stores/editorStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { formatDisplayPath } from '@/lib/workspace/format'

/**
 * Búsqueda y reemplazo global (v0.7.0, Fase 2): Ctrl+Shift+F.
 *
 * - Búsqueda en todo el workspace (regex / mayúsculas / palabra completa)
 *   con resultados agrupados por archivo (línea + columna, 1-based chars).
 * - Reemplazo por ARCHIVO seleccionado: el backend (`replace_in_file`)
   contiene la ruta, rechaza rutas protegidas y preserva el encoding;
 *   ANTES de tocar cada archivo se añade un checkpoint de Time Travel
 *   (rollback posible como en las escrituras del agente).
 */

interface SearchMatch {
  lineNumber: number
  column: number
  length: number
  text: string
}

interface SearchGroup {
  path: string
  matches: SearchMatch[]
}

interface SearchResult {
  groups: SearchGroup[]
  totalMatches: number
  truncated: boolean
}

interface SearchOptions {
  regex: boolean
  caseSensitive: boolean
  wholeWord: boolean
  maxResults?: number
}

export function SearchView() {
  const t = useT()
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const refreshTree = useWorkspaceStore((s) => s.refreshTree)
  const inputRef = useRef<HTMLInputElement>(null)

  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')
  const [regex, setRegex] = useState(false)
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [wholeWord, setWholeWord] = useState(false)
  const [searching, setSearching] = useState(false)
  const [result, setResult] = useState<SearchResult | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [replacing, setReplacing] = useState(false)
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)
  const [confirming, setConfirming] = useState(false)

  // Ctrl+Shift+F re-dispara el foco aunque la vista ya esté abierta
  useEffect(() => {
    const onFocus = (): void => inputRef.current?.focus()
    window.addEventListener('aether:focus-search', onFocus)
    return () => window.removeEventListener('aether:focus-search', onFocus)
  }, [])

  const doSearch = async (): Promise<void> => {
    if (!rootPath || !query.trim() || searching) return
    setSearching(true)
    setStatus(null)
    setConfirming(false)
    try {
      const options: SearchOptions = {
        regex,
        caseSensitive,
        wholeWord,
        maxResults: 500,
      }
      const result = await invoke<SearchResult>('search_workspace', { query, options })
      setResult(result)
      setSelected(new Set(result.groups.map((g) => g.path)))
      setExpanded(new Set(result.groups.slice(0, 3).map((g) => g.path)))
    } catch (e) {
      setResult(null)
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
    } finally {
      setSearching(false)
    }
  }

  const toggleFile = (path: string): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const toggleExpand = (path: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const selectedMatches = (result?.groups ?? []).filter((g) => selected.has(g.path)).reduce(
    (acc, g) => acc + g.matches.length,
    0,
  )

  const doReplace = async (): Promise<void> => {
    if (!result || replacing) return
    const groups = result.groups.filter((g) => selected.has(g.path))
    if (groups.length === 0) return
    setReplacing(true)
    setStatus(null)
    let replaced = 0
    let files = 0
    let errors = 0
    let lastError = ''
    const turnId = `search-replace-${Date.now()}`
    try {
      for (const group of groups) {
        try {
          // Checkpoint de Time Travel ANTES de modificar (patrón del agente)
          const previousContent = await useWorkspaceStore.getState().readFile(group.path)
          useAgentStore.getState().addCheckpoint({
            id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
            turnId,
            path: group.path,
            previousContent,
          })
          const count = await invoke<number>('replace_in_file', {
            path: group.path,
            query,
            replacement,
            options: { regex, caseSensitive, wholeWord } satisfies SearchOptions,
          })
          replaced += count
          files += 1
          // Las pestañas abiertas del archivo modificado se recargan
          void useEditorStore.getState().reloadExternally(group.path)
        } catch (e) {
          errors += 1
          lastError = e instanceof Error ? e.message : String(e)
        }
      }
      await refreshTree()
      if (errors > 0) {
        setStatus({ kind: 'error', message: `${lastError} (${errors} archivo(s) omitidos)` })
      } else {
        setStatus({ kind: 'ok', message: t('search.done').replace('{r}', String(replaced)).replace('{n}', String(files)) })
      }
      // Re-buscar para refrescar los resultados (los matches cambiaron)
      await doSearch()
    } finally {
      setReplacing(false)
      setConfirming(false)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 border-b border-aether-border p-3">
        <div className="flex items-center gap-1.5">
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void doSearch()
            }}
            placeholder={t('search.inputPlaceholder')}
            className="min-w-0 flex-1 rounded border border-aether-border bg-aether-bg px-2 py-1.5 text-[12px] text-aether-text outline-none focus:border-aether-accent"
          />
          <button
            onClick={() => void doSearch()}
            disabled={!query.trim() || searching}
            className="shrink-0 rounded bg-gradient-to-br from-aether-accent-strong to-aether-accent px-2.5 py-1.5 text-[11px] font-medium text-white disabled:opacity-40"
            title={t('search.title')}
          >
            🔍
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-aether-text-dim">
          <label className="flex cursor-pointer items-center gap-1" title={t('search.regexTitle')}>
            <input type="checkbox" checked={regex} onChange={(e) => setRegex(e.target.checked)} className="accent-aether-accent" />
            <span className={regex ? 'text-aether-accent' : undefined}>.* {t('search.regex')}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1" title={t('search.caseTitle')}>
            <input type="checkbox" checked={caseSensitive} onChange={(e) => setCaseSensitive(e.target.checked)} className="accent-aether-accent" />
            <span className={caseSensitive ? 'text-aether-accent' : undefined}>Aa {t('search.case')}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1" title={t('search.wordTitle')}>
            <input type="checkbox" checked={wholeWord} onChange={(e) => setWholeWord(e.target.checked)} className="accent-aether-accent" />
            <span className={wholeWord ? 'text-aether-accent' : undefined}>|ab| {t('search.word')}</span>
          </label>
        </div>

        {result && (
          <div className="flex items-center gap-1.5">
            <input
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              placeholder={t('search.replacePlaceholder')}
              className="min-w-0 flex-1 rounded border border-aether-border bg-aether-bg px-2 py-1 text-[12px] text-aether-text outline-none focus:border-aether-accent"
            />
            <button
              onClick={() => setConfirming(true)}
              disabled={replacing || selected.size === 0 || !result}
              title={t('search.replaceSelectedTitle')}
              className="shrink-0 rounded bg-gradient-to-br from-emerald-600 to-emerald-500 px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-40"
            >
              ⬇ {t('search.replaceSelected').replace('{n}', String(selected.size))}
            </button>
          </div>
        )}
        {result && (
          <p className="text-[11px] text-aether-text-dim">
            {searching
              ? t('search.searchingMsg')
              : `${t('search.matches').replace('{n}', String(result.totalMatches)).replace('{m}', String(result.groups.length))}${result.truncated ? ` ${t('search.truncated')}` : ''}`}
          </p>
        )}
      </div>

      {confirming && (
        <div className="mx-3 mt-2 rounded border border-amber-500/40 bg-amber-500/10 p-2.5">
          <p className="text-[12px] leading-relaxed text-aether-warning">
            {t('search.confirmReplaceBody').replace('{m}', String(selectedMatches)).replace('{n}', String(selected.size))}
          </p>
          <div className="mt-2 flex gap-2">
            <button
              onClick={() => void doReplace()}
              disabled={replacing}
              className="rounded bg-gradient-to-br from-emerald-600 to-emerald-500 px-3 py-1 text-[11px] font-medium text-white disabled:opacity-40"
            >
              ✓ {t('search.confirmYes')}
            </button>
            <button
              onClick={() => setConfirming(false)}
              className="rounded border border-aether-border px-3 py-1 text-[11px] text-aether-text-dim hover:text-aether-text"
            >
              ✕ {t('search.confirmNo')}
            </button>
          </div>
        </div>
      )}

      {status && (
        <p
          className={`mx-3 mt-2 rounded border px-2 py-1 text-[11px] ${
            status.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-aether-success'
              : 'border-red-500/40 bg-red-500/10 text-aether-danger'
          }`}
        >
          {status.message}
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {!rootPath && <p className="px-2 py-2 text-[12px] text-aether-text-dim">{t('search.noWorkspace')}</p>}
        {result?.groups.map((group) => {
          const isOpen = expanded.has(group.path)
          const isSelected = selected.has(group.path)
          return (
            <div key={group.path} className="mb-1 rounded border border-aether-border/60 bg-aether-bg/40">
              <div className="flex items-center gap-1.5 px-2 py-1.5">
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleFile(group.path)}
                  className="shrink-0 accent-aether-accent"
                />
                <button
                  onClick={() => toggleExpand(group.path)}
                  className="min-w-0 flex-1 truncate text-left text-[12px] text-aether-text hover:text-aether-accent"
                  title={group.path}
                >
                  <span className="text-aether-text-dim">{isOpen ? '▾' : '▸'} </span>
                  {formatDisplayPath(group.path)}
                  <span className="ml-1.5 text-[10px] text-aether-text-dim">({group.matches.length})</span>
                </button>
              </div>
              {isOpen &&
                group.matches.map((m, i) => (
                  <div
                    key={`${m.lineNumber}-${m.column}-${i}`}
                    className="flex gap-2 py-0.5 pl-8 pr-2 font-mono text-[11px] text-aether-text-dim"
                  >
                    <span className="w-10 shrink-0 select-none text-right">{m.lineNumber}:</span>
                    <span className="truncate">
                      {m.text.slice(0, Math.max(0, m.column - 1))}
                      <span className="bg-aether-accent/30 text-aether-text-strong">{m.text.slice(m.column - 1, m.column - 1 + m.length)}</span>
                      {m.text.slice(m.column - 1 + m.length)}
                    </span>
                  </div>
                ))}
            </div>
          )
        })}
        {result && result.groups.length === 0 && !searching && (
          <p className="px-2 py-2 text-[12px] text-aether-text-dim">{t('search.noResults')}</p>
        )}
      </div>
    </div>
  )
}
