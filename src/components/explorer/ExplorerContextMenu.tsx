import { useEffect, useState } from 'react'

import { useT } from '@/lib/i18n'
import { deleteFile } from '@/lib/workspace/fs'
import { useEditorStore } from '@/stores/editorStore'
import { useUiStore } from '@/stores/uiStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'

/**
 * Menú contextual del Explorador (v0.5.1): se abre con clic derecho sobre un
 * nodo y ofrece Eliminar con confirmación inline. Tras eliminar: cierra las
 * pestañas afectadas (el archivo o todo lo de dentro si es carpeta) y
 * refresca el árbol reactivo.
 *
 * La contención REAL la aplica Rust (delete_file con canonicalize — no se
 * puede borrar fuera del workspace ni la raíz).
 */
export function ExplorerContextMenu() {
  const menu = useUiStore((s) => s.explorerMenu)
  const setExplorerMenu = useUiStore((s) => s.setExplorerMenu)
  const setRenamingNode = useUiStore((s) => s.setRenamingNode)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const t = useT()

  // Esc cierra el menú (y su confirmación)
  useEffect(() => {
    if (!menu) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setExplorerMenu(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menu, setExplorerMenu])

  // reset del estado interno al cambiar de nodo
  useEffect(() => {
    setConfirming(false)
    setError(null)
  }, [menu?.path, menu?.x, menu?.y])

  if (!menu) return null

  const close = (): void => setExplorerMenu(null)

  const doDelete = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const root = useWorkspaceStore.getState().rootPath
      if (!root) throw new Error(t('side.noFolder'))
      await deleteFile(menu.path, root)

      // Cerrar pestañas afectadas: el archivo exacto o todo lo de dentro
      // si el nodo era una carpeta (cancela auto-guardados pendientes)
      const editor = useEditorStore.getState()
      const prefix = menu.isDir ? `${menu.path}/` : menu.path
      for (const tab of [...editor.tabs]) {
        if (tab.id === menu.path || tab.id.startsWith(prefix)) {
          editor.cancelAutoSave(tab.id)
          editor.closeTab(tab.id)
        }
      }
      await useWorkspaceStore.getState().refreshTree()
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  // clamp para no desbordar la ventana
  const x = Math.min(menu.x, window.innerWidth - 230)
  const y = Math.min(menu.y, window.innerHeight - (confirming ? 170 : 110))

  return (
    // overlay que captura el clic fuera (por debajo: z-30, bajo Ajustes)
    <div className="fixed inset-0 z-30" onMouseDown={close} onContextMenu={(e) => e.preventDefault()}>
      <div
        className="fixed w-56 rounded-lg border border-aether-border bg-aether-surface/95 shadow-2xl backdrop-blur-xl"
        style={{ left: x, top: y }}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <p className="truncate border-b border-aether-border px-3 py-1.5 text-[10px] uppercase tracking-wider text-aether-text-dim">
          {menu.isDir ? '📁' : '📄'} {menu.name}
        </p>

        {confirming ? (
          <div className="p-3">
            <p className="text-[12px] font-medium text-aether-warning">⚠ {t('explorer.deleteTitle')}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-aether-text-dim">
              {t('explorer.deleteConfirmBody').replace('{name}', menu.name)}
            </p>
            {error && (
              <p className="mt-2 rounded border border-red-500/40 bg-red-500/10 px-2 py-1 font-mono text-[10px] text-aether-danger">
                {error}
              </p>
            )}
            <div className="mt-2 flex gap-2">
              <button
                onClick={() => void doDelete()}
                disabled={busy}
                className="rounded border border-red-500/50 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-aether-danger transition-colors hover:bg-red-500/20 disabled:opacity-50"
              >
                {busy ? '⏳' : '🗑'} {t('explorer.delete')}
              </button>
              <button
                onClick={() => {
                  setConfirming(false)
                  setError(null)
                }}
                className="rounded border border-aether-border px-2.5 py-1 text-[11px] text-aether-text-dim transition-colors hover:bg-aether-hover"
              >
                {t('explorer.cancel')}
              </button>
            </div>
          </div>
        ) : (
          <div className="p-1.5">
            <button
              onClick={() => {
                setRenamingNode({ path: menu.path, name: menu.name, isDir: menu.isDir })
                close()
              }}
              className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-aether-text transition-colors hover:bg-aether-hover"
            >
              ✏️ {t('explorer.rename')}
            </button>
            <button
              onClick={() => setConfirming(true)}
              className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-aether-text transition-colors hover:bg-red-500/10 hover:text-aether-danger"
            >
              🗑️ {t('explorer.delete')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
