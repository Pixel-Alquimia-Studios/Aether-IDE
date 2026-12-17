import { ExplorerContextMenu } from '@/components/explorer/ExplorerContextMenu'
import { SearchView } from '@/components/search/SearchView'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { useEffect, useMemo, useState } from 'react'
import type { UnlistenFn } from '@tauri-apps/api/event'

import { FileTreeNode } from '@/components/explorer/FileTreeNode'
import { ExtensionsView } from '@/components/extensions/ExtensionsView'
import { GitView } from '@/components/git/GitView'
import { useT } from '@/lib/i18n'
import { useEditorStore } from '@/stores/editorStore'
import { useUiStore } from '@/stores/uiStore'
import { fileExists, writeFile as fsWriteFile } from '@/lib/workspace/fs'
import { validateNewName } from '@/lib/workspace/naming'
import { useWorkspaceStore } from '@/stores/workspaceStore'

const SIDEBAR_KEY_BY_VIEW = {
  explorer: 'side.explorer',
  search: 'side.search',
  ai: 'side.ai',
  git: 'side.git',
  extensions: 'side.extensions',
  settings: 'side.settings',
} as const

export function Sidebar() {
  const activeView = useUiStore((s) => s.activeView)
  const rootName = useWorkspaceStore((s) => s.rootName)
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const fileTree = useWorkspaceStore((s) => s.fileTree)
  const loading = useWorkspaceStore((s) => s.loading)
  const error = useWorkspaceStore((s) => s.error)
  const openWorkspace = useWorkspaceStore((s) => s.openWorkspace)
  const refreshTree = useWorkspaceStore((s) => s.refreshTree)
  const openUntitledFile = useEditorStore((s) => s.openUntitledFile)
  const openFile = useEditorStore((s) => s.openFile)
  const activeTabId = useEditorStore((s) => s.activeTabId)
  const t = useT()

  // v0.5.1: el botón + crea un archivo REAL en la carpeta activa (la de la
  // pestaña activa; si no hay o está fuera del workspace → raíz). El buffer
  // untitled queda como fallback sin workspace.
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [newError, setNewError] = useState<string | null>(null)
  // v0.7.0 (pulido): drop EXTERNO desde el explorador del SO — los archivos
  // se copian a la carpeta activa; los existentes se omiten salvo confirmación
  const [dropStatus, setDropStatus] = useState<string | null>(null)

  const activeDir = useMemo(() => {
    if (!rootPath) return null
    const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/$/, '')
    const root = norm(rootPath)
    const active = activeTabId ? norm(activeTabId) : null
    if (active && active.toLowerCase().startsWith(root.toLowerCase() + '/')) {
      const parent = active.slice(0, active.lastIndexOf('/'))
      return parent.length > root.length ? parent : root
    }
    return root
  }, [rootPath, activeTabId])

  // v0.7.0 (pulido): drag & drop EXTERNO (desde el explorador de Windows).
  // Tauri intercepta el drop del SO a nivel de webview (dragDropEnabled) y
  // entrega las rutas absolutas; se copian a la carpeta activa o a la raíz.
  useEffect(() => {
    if (!isTauri()) return
    let disposed = false
    let unlisten: UnlistenFn | null = null
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type !== 'drop') return
        const paths = event.payload.paths ?? []
        const dir = activeDir ?? rootPath
        if (paths.length === 0 || !dir) return
        void (async () => {
          try {
            let [copied, skipped] = await invoke<[number, number]>('copy_into_workspace', {
              paths,
              toDir: dir,
              overwrite: false,
            })
            if (skipped > 0) {
              if (
                window.confirm(t('side.dropOverwriteConfirm').replace('{n}', String(skipped)))
              ) {
                ;[copied, skipped] = await invoke<[number, number]>('copy_into_workspace', {
                  paths,
                  toDir: dir,
                  overwrite: true,
                })
              }
            }
            setDropStatus(t('side.dropCopied').replace('{n}', String(copied)))
            await refreshTree()
            window.setTimeout(() => {
              if (!disposed) setDropStatus(null)
            }, 4000)
          } catch (e) {
            setDropStatus(e instanceof Error ? e.message : String(e))
          }
        })()
      })
      .then((u) => {
        if (disposed) u()
        else unlisten = u
      })
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [activeDir, rootPath, refreshTree, t])

  const onPlus = (): void => {
    if (!rootPath) {
      void openUntitledFile()
      return
    }
    setCreating(true)
    setNewName('')
    setNewError(null)
  }

  const createFile = async (): Promise<void> => {
    const name = newName.trim()
    if (!name) {
      setCreating(false)
      return
    }
    // B-13: mismas reglas que el backend (validate_new_name)
    const nameCheck = validateNewName(name)
    if (nameCheck === 'invalid') {
      setNewError(t('side.newFileInvalid'))
      return
    }
    if (nameCheck === 'reserved') {
      setNewError(t('side.newFileReserved'))
      return
    }
    const dir = activeDir ?? rootPath ?? ''
    const targetPath = dir ? `${dir}/${name}` : name
    try {
      // B-04: el botón + NUNCA sobrescribe — si ya existe, error inline
      if (await fileExists(targetPath)) {
        setNewError(t('side.newFileExists'))
        return
      }
      await fsWriteFile(targetPath, '')
      // expandir la carpeta destino para que el archivo sea visible
      useWorkspaceStore.setState((st) => ({
        expandedDirs: new Set([...st.expandedDirs, dir]),
      }))
      await refreshTree()
      void openFile(targetPath)
      setCreating(false)
      setNewName('')
    } catch (e) {
      setNewError(e instanceof Error ? e.message : String(e))
    }
  }

  const titleKey = SIDEBAR_KEY_BY_VIEW[activeView as keyof typeof SIDEBAR_KEY_BY_VIEW] ?? 'side.explorer'

  return (
    <div className="flex w-64 flex-col border-r border-aether-border bg-aether-surface">
      <div className="flex items-center justify-between px-3 pb-1 pt-2.5">
        <span className="text-[10px] font-semibold tracking-[0.08em] text-aether-text-dim uppercase">
          {t(titleKey as never)}
        </span>
        {activeView === 'explorer' && (
          <div className="flex items-center gap-0.5">
            <button
              title={t('side.newFile')}
              onClick={onPlus}
              className="rounded px-1.5 py-0.5 text-[12px] text-aether-text-dim hover:bg-aether-hover-strong hover:text-aether-text"
            >
              ＋
            </button>
            <button
              title={t('side.refresh')}
              onClick={() => void refreshTree()}
              className="rounded px-1.5 py-0.5 text-[12px] text-aether-text-dim hover:bg-aether-hover-strong hover:text-aether-text"
            >
              ↻
            </button>
          </div>
        )}
      </div>
      <div
        className="flex-1 overflow-x-hidden overflow-y-auto pb-2"
        onDragOver={(e) => {
          // Soltar sobre el fondo del árbol = mover a la RAÍZ (solo DnD interno)
          if (e.dataTransfer.types.includes('application/aether-path')) e.preventDefault()
        }}
        onDrop={(e) => {
          if (e.target !== e.currentTarget || !rootPath) return
          e.preventDefault()
          const from = e.dataTransfer.getData('application/aether-path')
          if (from && !from.replace(/\\/g, '/').toLowerCase().startsWith(rootPath.replace(/\\/g, '/').toLowerCase() + '/')) {
            void (async () => {
              try {
                await invoke('move_path_in', { from, toDir: rootPath, overwrite: false })
                await refreshTree()
              } catch (err) {
                window.alert(err instanceof Error ? err.message : String(err))
              }
            })()
          }
        }}
      >
        {activeView === 'explorer' && (
          <>
            <button
              onClick={() => void openWorkspace()}
              title={t('side.openFolder')}
              className="group flex w-full items-center gap-1 px-3 py-1 text-left"
            >
              <span className="text-[9px] leading-none text-aether-text-dim transition-transform">▾</span>
              <span className="min-w-0 flex-1 truncate text-[11px] font-semibold tracking-wide text-aether-text group-hover:text-aether-text-strong">
                {rootName ?? t('side.noFolder')}
              </span>
              <span className="shrink-0 text-[12px] opacity-0 transition-opacity group-hover:opacity-100" title={t('side.openFolder')}>
                📂
              </span>
            </button>
            {loading && <p className="px-3 py-1 text-[12px] text-aether-text-dim">{t('side.loading')}</p>}
            {error && <p className="px-3 py-1 text-[11px] text-aether-danger">{error}</p>}
            {creating && activeDir && (
              <div className="min-w-0 overflow-hidden px-3 py-1">
                <p
                  className="mb-1 truncate rounded bg-aether-bg px-1.5 py-0.5 font-mono text-[10px] text-aether-text-dim"
                  title={activeDir}
                >
                  📁 en: {activeDir}
                </p>
                <input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void createFile()
                    if (e.key === 'Escape') setCreating(false)
                  }}
                  placeholder={t('side.newFilePlaceholder')}
                  className="min-w-0 w-full rounded border border-aether-accent bg-aether-bg px-2 py-1 text-[12px] text-aether-text outline-none placeholder:text-aether-text-dim"
                />
                {newError && (
                  <p className="mt-1 text-[10px] text-aether-danger">{newError}</p>
                )}
              </div>
            )}
            <div className="mt-0.5">
              {fileTree.map((node) => (
                <FileTreeNode key={node.path} node={node} depth={0} />
              ))}
            </div>
            {dropStatus && (
              <p className="mx-3 mt-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] text-aether-success">
                {dropStatus}
              </p>
            )}
            {!loading && fileTree.length === 0 && !error && (
              <p className="px-3 py-2 text-[12px] text-aether-text-dim">{t('side.openFolderHint')}</p>
            )}
            {/* Menú contextual del Explorador (Eliminar con confirmación) */}
            <ExplorerContextMenu />
          </>
        )}
        {activeView === 'search' && <SearchView />}
        {activeView === 'git' && <GitView />}
        {activeView === 'extensions' && <ExtensionsView />}
      </div>
    </div>
  )
}
