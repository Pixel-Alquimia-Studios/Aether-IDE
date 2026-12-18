import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react'

import { useEditorStore } from '@/stores/editorStore'
import { useGitStore } from '@/stores/gitStore'
import {
  useVsxStore,
  getMaterialFileIcon,
  getMaterialFolderIcon,
  svgToDataUrl,
} from '@/lib/vsx/materialIcons'
import { useT } from '@/lib/i18n'
import { useAgentStore } from '@/stores/agentStore'
import { useUiStore } from '@/stores/uiStore'
import { invoke } from '@tauri-apps/api/core'
import { fileExists } from '@/lib/workspace/fs'
import { samePath, validateNewName } from '@/lib/workspace/naming'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import type { FileNode } from '@/types/workspace'

const STATUS_COLORS: Record<string, string> = {
  M: '#e2c08d',
  U: '#73c991',
  A: '#73c991',
  D: '#f14c4c',
  R: '#73c991',
}

// Iconos de archivo por extensión (glifo coloreado, fallback sin Material Icons)
const FILE_ICONS: Record<string, { glyph: string; color: string }> = {
  ts: { glyph: 'TS', color: '#4d9cd6' },
  tsx: { glyph: 'TSX', color: '#4d9cd6' },
  js: { glyph: 'JS', color: '#e8d44d' },
  jsx: { glyph: 'JSX', color: '#e8d44d' },
  json: { glyph: '{}', color: '#cbcb41' },
  css: { glyph: '#', color: '#519aba' },
  scss: { glyph: '#', color: '#c6538c' },
  less: { glyph: '#', color: '#519aba' },
  html: { glyph: '<>', color: '#e37e51' },
  md: { glyph: 'MD', color: '#519aba' },
  rs: { glyph: 'RS', color: '#dea584' },
  py: { glyph: 'PY', color: '#4b8bbe' },
  go: { glyph: 'GO', color: '#519aba' },
  toml: { glyph: 'T', color: '#9c4221' },
  yml: { glyph: 'Y', color: '#cbcb41' },
  yaml: { glyph: 'Y', color: '#cbcb41' },
  xml: { glyph: '<>', color: '#e37e51' },
  sql: { glyph: 'DB', color: '#dd8a53' },
  sh: { glyph: '$_', color: '#89d185' },
}

function FileIcon({ name }: { name: string }) {
  // 1. Icono oficial del Material Icon Theme (Open VSX) si está cargado
  const material = getMaterialFileIcon(name, useVsxStore((s) => s.data))
  if (material) {
    return (
      <span className="flex h-[22px] w-6 shrink-0 items-center justify-center">
        <img src={svgToDataUrl(material)} alt="" width={16} height={16} />
      </span>
    )
  }

  // 2. Fallback: glifo coloreado por extensión
  const ext = name.includes('.') ? (name.split('.').pop()?.toLowerCase() ?? '') : ''
  const icon = FILE_ICONS[ext]
  if (!icon) {
    return (
      <span className="w-6 shrink-0 text-center font-mono text-[9px] text-aether-text-dim">
        □
      </span>
    )
  }
  return (
    <span
      className="w-6 shrink-0 text-center font-mono text-[9px] font-bold leading-[22px]"
      style={{ color: icon.color }}
    >
      {icon.glyph}
    </span>
  )
}

function FolderIcon({ name, expanded }: { name: string; expanded: boolean }) {
  const material = getMaterialFolderIcon(name, expanded, useVsxStore((s) => s.data))
  if (material) {
    return (
      <span className="flex h-[22px] w-6 shrink-0 items-center justify-center">
        <img src={svgToDataUrl(material)} alt="" width={16} height={16} />
      </span>
    )
  }
  return <span className="text-[11px] leading-none">{expanded ? '📂' : '📁'}</span>
}

export function FileTreeNode({ node, depth }: { node: FileNode; depth: number }) {
  const t = useT()
  const expandedDirs = useWorkspaceStore((s) => s.expandedDirs)
  const refreshTree = useWorkspaceStore((s) => s.refreshTree)
  const renameTabPath = useEditorStore((s) => s.renameTabPath)
  const renameCheckpointPaths = useAgentStore((s) => s.renameCheckpointPaths)
  const toggleDir = useWorkspaceStore((s) => s.toggleDir)
  const openFile = useEditorStore((s) => s.openFile)
  const activeTabId = useEditorStore((s) => s.activeTabId)
  const gitStatus = useGitStore((s) => s.status)
  const rootPath = useWorkspaceStore((s) => s.rootPath)

  /** v0.7.0 (Fase de pulido): mover con drag & drop INTERNO — suelta un
   *  archivo/carpeta sobre una carpeta del árbol. El backend (move_path_in)
   *  valida contención, protegidas y auto-nesting; si el destino existe,
   *  pide confirmación antes de sobrescribir. */
  const handleDropMove = async (from: string, toDir: string): Promise<void> => {
    if (!rootPath || samePath(from, toDir)) return
    const name = from.split(/[\\/]/).pop() ?? ''
    const destPath = `${toDir}/${name}`
    try {
      if (await fileExists(destPath)) {
        if (!window.confirm(t('explorer.overwriteConfirm').replace('{name}', name))) return
        await invoke('move_path_in', { from, toDir, overwrite: true })
      } else {
        await invoke('move_path_in', { from, toDir, overwrite: false })
      }
      // Pestañas y Time Travel siguen al archivo (como el renombrado)
      renameTabPath(from, destPath)
      renameCheckpointPaths(from, destPath, node.kind === 'directory')
      await refreshTree()
    } catch (e) {
      // Errores del backend (protegidas, self-nesting, no existe)
      window.alert(e instanceof Error ? e.message : String(e))
    }
  }

  const isDir = node.kind === 'directory'
  const isExpanded = expandedDirs.has(node.path)
  // B-11: el id de la pestaña pudo crearse con '/' (botón +) y el nodo viene
  // con '\' (Rust) — mismo archivo; se compara con clave canónica
  const isActive = activeTabId !== null && samePath(activeTabId, node.path)
  // Badge de estado git (M/U/D/A) estilo VS Code
  const gitEntry = gitStatus.find((f) => f.path === node.path)
  const gitColor = gitEntry ? STATUS_COLORS[gitEntry.status] : undefined

  const handleClick = (): void => {
    if (isDir) {
      toggleDir(node.path)
    } else {
      void openFile(node.path)
    }
  }

  // v0.5.1: menú contextual (Eliminar) — la posición del cursor abre el menú
  const setExplorerMenu = useUiStore((s) => s.setExplorerMenu)
  const handleContextMenu = (e: ReactMouseEvent): void => {
    e.preventDefault()
    setExplorerMenu({ path: node.path, name: node.name, isDir, x: e.clientX, y: e.clientY })
  }
  // v0.5.1: renombrar inline (✏️ del menú contextual o F2 con el nodo enfocado)
  const renamingNode = useUiStore((s) => s.renamingNode)
  const setRenamingNode = useUiStore((s) => s.setRenamingNode)
  const renaming = renamingNode?.path === node.path
  const handleKeyDown = (e: ReactKeyboardEvent): void => {
    if (e.key === 'F2') {
      e.preventDefault()
      setRenamingNode({ path: node.path, name: node.name, isDir })
    }
  }

  return (
    <>
      {renaming && (
        <RenameInput node={node} depth={depth} rootPath={rootPath} />
      )}
      {!renaming && (
      <button
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        onKeyDown={handleKeyDown}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('application/aether-path', node.path)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragOver={(e) => {
          if (isDir) {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
          }
        }}
        onDrop={(e) => {
          if (!isDir) return
          e.preventDefault()
          e.stopPropagation()
          const from = e.dataTransfer.getData('application/aether-path')
          if (from && from !== node.path) void handleDropMove(from, node.path)
        }}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
        title={node.path}
        className={`group flex h-[24px] w-full items-center gap-1 pr-2 text-left text-[13px] transition-colors ${
          isActive
            ? 'border-l-2 border-aether-accent bg-aether-hover text-aether-text-strong'
            : 'border-l-2 border-transparent text-aether-text hover:bg-aether-hover'
        }`}
      >
        <span
          className="w-3.5 shrink-0 text-center text-[9px] leading-none text-aether-text-dim transition-transform duration-100"
          style={{ transform: isDir && isExpanded ? 'rotate(90deg)' : 'none' }}
        >
          {isDir ? '▶' : ''}
        </span>
        {isDir ? <FolderIcon name={node.name} expanded={isExpanded} /> : <FileIcon name={node.name} />}
        <span className={`min-w-0 flex-1 truncate ${isDir ? 'font-medium' : ''}`}>{node.name}</span>
        {gitColor && (
          <span className="ml-1 shrink-0 text-[10px] font-bold" style={{ color: gitColor }}>
            {gitEntry?.status}
          </span>
        )}
      </button>
      )}
      {isDir && isExpanded && (
        <div className="relative">
          {/* Indent guide estilo VS Code */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-aether-hover"
            style={{ left: `${depth * 14 + 13}px` }}
          />
          {node.children?.map((child) => (
            <FileTreeNode key={child.path} node={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </>
  )
}

/**
 * Input inline de renombrado (v0.5.1): muestra el nombre COMPLETO con
 * extensión; en archivos preselecciona el nombre base (antes del último
 * punto) para editar nombre o extensión cómodamente. Enter confirma,
 * Esc/clic fuera cancela. El rename real lo hace rename_path (Rust).
 */
function RenameInput({ node, depth, rootPath }: { node: FileNode; depth: number; rootPath: string | null }) {
  const setRenamingNode = useUiStore((s) => s.setRenamingNode)
  const refreshTree = useWorkspaceStore((s) => s.refreshTree)
  const renameTabPath = useEditorStore((s) => s.renameTabPath)
  const renameCheckpointPaths = useAgentStore((s) => s.renameCheckpointPaths)
  const t = useT()
  const inputRef = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState(node.name)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // foco + preselección: nombre base (archivos) o todo (carpetas)
  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.focus()
    if (node.kind !== 'directory') {
      const dot = node.name.lastIndexOf('.')
      const end = dot > 0 ? dot : node.name.length
      input.setSelectionRange(0, end)
    } else {
      input.select()
    }
  }, [])

  const cancel = (): void => setRenamingNode(null)

  const confirm = async (): Promise<void> => {
    const newName = value.trim()
    if (!newName || newName === node.name) {
      cancel()
      return
    }
    // B-13: mismas reglas que el backend (validate_new_name)
    const nameCheck = validateNewName(newName)
    if (nameCheck === 'invalid') {
      setError(t('explorer.renameInvalid'))
      return
    }
    if (nameCheck === 'reserved') {
      setError(t('explorer.renameReserved'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const parent = node.path.slice(0, Math.max(node.path.lastIndexOf('/'), node.path.lastIndexOf('\\')))
      const newPath = parent ? `${parent}/${newName}` : newName
      await invoke('rename_path', { oldPath: node.path, newName: newName, root: rootPath! })
      // pestañas (id/título/idioma, conservando contenido y dirty) + Time Travel
      renameTabPath(node.path, newPath)
      renameCheckpointPaths(node.path, newPath, node.kind === 'directory')
      await refreshTree()
      setRenamingNode(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      style={{ paddingLeft: `${depth * 14 + 6}px` }}
      className="min-w-0 overflow-hidden py-0.5 pr-2"
    >
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void confirm()
          if (e.key === 'Escape') cancel()
        }}
        onBlur={() => {
          if (!busy) cancel()
        }}
        className="w-full rounded border border-aether-accent bg-aether-bg px-1.5 py-0.5 text-[13px] text-aether-text outline-none"
      />
      {error && <p className="mt-0.5 text-[10px] text-aether-danger">{error}</p>}
    </div>
  )
}