import { useEffect, useRef, useState } from 'react'
import type { editor } from 'monaco-editor'

import Editor from '@monaco-editor/react'

// Side-effect: workers locales + tema aether-dark + instancia local de Monaco
import '@/lib/monaco/setup'
import { useT } from '@/lib/i18n'
import { monacoThemeFor } from '@/lib/appearance'
import { InlineEditWidget } from '@/components/editor/InlineEditWidget'
import { ImageViewer } from '@/components/editor/ImageViewer'
import { useEditorStore } from '@/stores/editorStore'
import { setEditorInstance, getEditorInstance } from '@/lib/monaco/editorRef'
import { useGitStore } from '@/stores/gitStore'
import { useUiStore } from '@/stores/uiStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { monaco } from '@/lib/monaco/setup'
import { ProblemsStrip } from '@/components/editor/ProblemsStrip'
import { HtmlPreview } from '@/components/editor/HtmlPreview'

// Contenedor de la zona de edición: barra de tabs + Monaco.
// El prop `path` crea un modelo por archivo (Uri → Model), preservando
// cursor e historial de undo/redo al cambiar de pestaña.
export function EditorView() {
  const tabs = useEditorStore((s) => s.tabs)
  const activeTabId = useEditorStore((s) => s.activeTabId)
  const setActiveTab = useEditorStore((s) => s.setActiveTab)

  // Fase 5 (v0.7.0): pestaña en vista previa de HTML
  const [previewingTabId, setPreviewingTabId] = useState<string | null>(null)
  const t = useT()
  const closeTab = useEditorStore((s) => s.closeTab)
  const updateContent = useEditorStore((s) => s.updateContent)
  const editorError = useEditorStore((s) => s.error)
  const clearEditorError = () => useEditorStore.setState({ error: null })
  const inlineEditOpen = useUiStore((s) => s.inlineEditOpen)
  // v0.7.1: preferencias de apariencia/editor (tema, fuente, wrap, minimap,
  // tabSize) — el prop `theme`/`options` de <Editor /> reacciona en vivo
  const editorPrefs = useUiStore((s) => s.editorPrefs)
  const activeTab = tabs.find((t) => t.id === activeTabId)

  // Gutter diff de Git: decoraciones en el margen según las líneas cambiadas
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const diffByPath = useGitStore((s) => s.diffByPath)
  const fetchDiff = useGitStore((s) => s.fetchDiff)
  const decorationsRef = useRef<editor.IEditorDecorationsCollection | null>(null)
  const isImageTab = activeTab?.kind === 'image'

  useEffect(() => {
    const editor = getEditorInstance()
    // Sin gutter para tabs de imagen (no hay editor activo ni diff que mostrar)
    if (!editor || !activeTabId || !rootPath || isImageTab) return
    const lines = diffByPath[activeTabId]
    if (lines === undefined) {
      void fetchDiff(activeTabId)
      return
    }
    const decorations = lines.map((line) => ({
      range: new monaco.Range(line.lineNumber, 1, line.lineNumber, 1),
      options: {
        linesDecorationsClassName:
          line.kind === 'added' ? 'git-gutter-added' : 'git-gutter-modified',
      },
    }))
    if (decorationsRef.current) {
      decorationsRef.current.set(decorations)
    } else {
      decorationsRef.current = editor.createDecorationsCollection(decorations)
    }
  }, [activeTabId, diffByPath, rootPath, fetchDiff, isImageTab])

  if (tabs.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-aether-text-dim">
        <div className="text-center">
          <p className="text-lg">Aether IDE</p>
          <p className="mt-2 text-sm">Selecciona un archivo en el Explorer para empezar</p>
        </div>
      </div>
    )
  }

  return (
    <div className="relative flex min-w-0 flex-1 flex-col">
      {/* LOW (v0.3.1): los errores del editor ya no son invisibles — antes
          fallaba en silencio abrir un archivo ilegible/demasiado grande */}
      {editorError && (
        <div className="flex items-center gap-2 border-b border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[12px] text-aether-danger">
          <span className="min-w-0 flex-1 truncate" title={editorError}>
            ⚠ {editorError}
          </span>
          <button
            title="Descartar"
            onClick={clearEditorError}
            className="rounded px-1 hover:bg-aether-hover-strong"
          >
            ✕
          </button>
        </div>
      )}
      {/* Barra de tabs */}
      <div className="flex h-9 items-stretch overflow-x-auto border-b border-aether-border bg-aether-surface">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId
          return (
            <div
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`group flex cursor-pointer items-center gap-2 border-r border-aether-border px-3 text-[13px] ${
                isActive
                  ? 'bg-aether-bg text-aether-text-strong'
                  : 'text-aether-text-dim hover:bg-aether-hover hover:text-aether-text'
              }`}
            >
              <span>
                {tab.title}
                {tab.isDirty && <span className="ml-1 text-aether-accent">●</span>}
              </span>
              {/* Fase 5 (v0.7.0): botón de vista previa para HTML */}
              {tab.kind === 'text' && tab.id.endsWith('.html') && (
                <button
                  title={previewingTabId === tab.id ? t('editor.previewClose') : t('editor.previewOpen')}
                  onClick={(e) => {
                    e.stopPropagation()
                    setPreviewingTabId(previewingTabId === tab.id ? null : tab.id)
                  }}
                  className="rounded px-1 text-aether-text-dim opacity-0 group-hover:opacity-100 hover:bg-aether-hover-strong"
                >
                  👁
                </button>
              )}
              <button
                title="Cerrar"
                onClick={(e) => {
                  e.stopPropagation()
                  closeTab(tab.id)
                }}
                className="rounded px-1 text-aether-text-dim opacity-0 group-hover:opacity-100 hover:bg-aether-hover-strong"
              >
                ×
              </button>
            </div>
          )
        })}
      </div>

      {/* LSP (Fase 3): tira de problemas del archivo activo */}
      <ProblemsStrip path={activeTab?.kind === 'text' ? (activeTab.id ?? null) : null} />

      {/* Contenido: Monaco para texto, visualizador para imágenes, vista previa HTML */}
      {activeTab?.kind === 'image' ? (
        <ImageViewer tab={activeTab} />
      ) : previewingTabId === activeTab?.id && activeTab?.id.endsWith('.html') ? (
        <HtmlPreview path={activeTab.id} content={activeTab.content} />
      ) : (
        activeTab && (
          <Editor
            path={activeTab.id}
            language={activeTab.language}
            value={activeTab.content}
            theme={monacoThemeFor(editorPrefs.theme)}
            onChange={(value) => updateContent(activeTab.id, value ?? '')}
            onMount={(editor) => setEditorInstance(editor)}
            loading={<div className="p-4 text-aether-text-dim">Cargando editor…</div>}
            options={{
              fontSize: editorPrefs.fontSize,
              fontFamily: "'Cascadia Code', Consolas, monospace",
              fontLigatures: true,
              tabSize: editorPrefs.tabSize,
              automaticLayout: true,
              minimap: { enabled: editorPrefs.minimap },
              wordWrap: editorPrefs.wordWrap ? 'on' : 'off',
              scrollBeyondLastLine: false,
              smoothScrolling: true,
              cursorBlinking: 'smooth',
              padding: { top: 8 },
            }}
          />
        )
      )}

      {/* Edit with prompt (Ctrl+I): diff inline sobre la selección */}
      {inlineEditOpen && <InlineEditWidget />}
    </div>
  )
}
