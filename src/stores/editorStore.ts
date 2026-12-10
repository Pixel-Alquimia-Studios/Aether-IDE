import { create } from 'zustand'

import { getLanguageFromPath } from '@/lib/workspace/language'
import {
  isInsideRoot,
  pickSaveFile,
  readFileBase64,
  readFileUser,
  writeFileUser,
  writeFile as fsWriteFile,
} from '@/lib/workspace/fs'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { samePath } from '@/lib/workspace/naming'
import { lspChangeFile, lspCloseFile, lspOpenFile, lspTargetForPath } from '@/lib/lsp/lsp'
import { getEditorInstance } from '@/lib/monaco/editorRef'
import { useUiStore } from '@/stores/uiStore'
import { useAgentStore } from '@/stores/agentStore'
import { tSync } from '@/lib/i18n'
import type { EditorTab } from '@/types/editor'

// Extensiones que se abren en el visualizador de imágenes (v0.3.0, fase B)
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'svg', 'avif'])

function isImagePath(path: string): boolean {
  const ext = (path.split('.').pop() ?? '').toLowerCase()
  return IMAGE_EXTENSIONS.has(ext)
}

/** MIME type correspondiente a la extensión de imagen */
function imageMime(path: string): string {
  const ext = (path.split('.').pop() ?? '').toLowerCase()
  if (ext === 'svg') return 'image/svg+xml'
  if (ext === 'jpg') return 'image/jpeg'
  return `image/${ext}`
}

// Temporizadores del auto-guardado (menú Archivo → Auto Save), uno por
// pestaña: un debounce global único cancelaba el guardado pendiente de una
// pestaña cuando se editaba otra dentro del intervalo
const autoSaveTimers = new Map<string, number>()
// LSP (Fase 3): didChange con debounce propio (800 ms) + versiones por pestaña
const lspTimers = new Map<string, number>()
const lspVersions = new Map<string, number>()

function cancelAutoSaveTimer(id: string): void {
  const timer = autoSaveTimers.get(id)
  if (timer !== undefined) {
    window.clearTimeout(timer)
    autoSaveTimers.delete(id)
  }
}

/** ¿La ruta requiere los comandos de usuario (fuera del workspace)? */
function isUserPath(path: string): boolean {
  const root = useWorkspaceStore.getState().rootPath
  return root !== null && !isInsideRoot(path, root)
}

interface EditorState {
  tabs: EditorTab[]
  activeTabId: string | null
  error: string | null

  openFile: (path: string) => Promise<void>
  openUntitledFile: () => Promise<void>
  closeTab: (id: string) => void
  closeAllTabs: () => void
  setActiveTab: (id: string) => void
  updateContent: (id: string, content: string) => void
  saveTab: (id: string, opts?: { auto?: boolean }) => Promise<void>
  saveTabAs: (id: string, newPath: string) => Promise<void>
  /** Renombrar (v0.5.1): actualiza id/título/idioma de la pestaña SIN tocar
   *  el contenido ni el dirty (los cambios sin guardar sobreviven) */
  renameTabPath: (oldPath: string, newPath: string) => void
  reloadExternally: (path: string, force?: boolean) => Promise<void>
  insertAtCursor: (text: string) => void
  /** Cancela un auto-guardado pendiente de una pestaña (p. ej. antes de un rollback) */
  cancelAutoSave: (id: string) => void
}

export const useEditorStore = create<EditorState>()((set, get) => ({
  tabs: [],
  activeTabId: null,
  error: null,

  openFile: async (path) => {
    const { tabs } = get()
    // B-11: el árbol de Rust entrega '\' y el botón + arma la ruta con '/' —
    // se compara con clave canónica (separadores/casing de Windows) para no
    // abrir una pestaña DUPLICADA del mismo archivo
    const existing = tabs.find((t) => samePath(t.id, path))
    if (existing) {
      set({ activeTabId: existing.id })
      return
    }
    try {
      const name = path.split(/[\\/]/).pop() ?? path
      // Imágenes: lectura binaria → data URL; el tab se renderiza con el
      // visualizador (sin Monaco, sin edición, sin dirty)
      if (isImagePath(path)) {
        const base64 = await readFileBase64(path)
        const tab: EditorTab = {
          id: path,
          title: name,
          content: '',
          language: 'image',
          isDirty: false,
          kind: 'image',
          dataUrl: `data:${imageMime(path)};base64,${base64}`,
        }
        set({ tabs: [...get().tabs, tab], activeTabId: tab.id, error: null })
        return
      }
      const content = isUserPath(path)
        ? await readFileUser(path)
        : await useWorkspaceStore.getState().readFile(path)
      const tab: EditorTab = {
        id: path,
        title: name,
        content,
        language: getLanguageFromPath(path),
        isDirty: false,
        savedContent: content,
      }
      set({ tabs: [...get().tabs, tab], activeTabId: tab.id, error: null })
      // LSP (Fase 3): textDocument/didOpen — el servidor ya arrancó o falla
      // suave (indicador discreto)
      void lspOpenFile(path, content)
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) })
    }
  },

  closeTab: (id) => {
    // B-11: el id puede llegar con otro separador/casing (rollback usa la
    // ruta del backend) — se resuelve contra las pestañas con clave canónica
    const target = get().tabs.find((t) => samePath(t.id, id))
    if (!target) return
    cancelAutoSaveTimer(target.id)
    // LSP (Fase 3): didClose limpia diagnostics del archivo
    void lspCloseFile(target.id)
    set((state) => {
      const idx = state.tabs.findIndex((t) => t.id === target.id)
      const tabs = state.tabs.filter((t) => t.id !== target.id)
      let activeTabId = state.activeTabId
      if (activeTabId === target.id) {
        activeTabId = tabs[Math.min(idx, tabs.length - 1)]?.id ?? null
      }
      return { tabs, activeTabId }
    })
  },

  closeAllTabs: () => {
    for (const timer of autoSaveTimers.values()) window.clearTimeout(timer)
    autoSaveTimers.clear()
    set({ tabs: [], activeTabId: null })
  },

  setActiveTab: (id) => set({ activeTabId: id }),

  updateContent: (id, content) => {
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === id ? { ...t, content, isDirty: true } : t)),
    }))
    // LSP (Fase 3): didChange con debounce propio — diagnostics casi en vivo
    // (independiente del Auto Save; los archivos untitled no tienen ruta)
    if (!id.startsWith('untitled-') && lspTargetForPath(id)) {
      lspVersions.set(id, (lspVersions.get(id) ?? 1) + 1)
      const version = lspVersions.get(id) ?? 1
      const pending = lspTimers.get(id)
      if (pending !== undefined) window.clearTimeout(pending)
      lspTimers.set(
        id,
        window.setTimeout(() => {
          lspTimers.delete(id)
          void lspChangeFile(id, content, version)
        }, 800),
      )
    }
    // Auto Save: debounce de 1 s tras la última edición, por pestaña. Las
    // pestañas sin título no tienen ruta en disco: exigen Save As manual
    // (escribir su id relativo lanzaba "Directorio padre inexistente")
    if (!useUiStore.getState().autoSave || id.startsWith('untitled-')) return
    cancelAutoSaveTimer(id)
    autoSaveTimers.set(
      id,
      window.setTimeout(() => {
        autoSaveTimers.delete(id)
        void get().saveTab(id, { auto: true })
      }, 1000),
    )
  },

  // Menú Archivo → New File: pestaña sin guardar con nombre autoincremental
  openUntitledFile: async () => {
    const existing = get().tabs.map((t) => t.id)
    let n = 1
    let path = `untitled-${n}.ts`
    while (existing.includes(path)) {
      n += 1
      path = `untitled-${n}.ts`
    }
    const tab: EditorTab = {
      id: path,
      title: path,
      content: '',
      language: getLanguageFromPath(path),
      isDirty: true,
    }
    set({ tabs: [...get().tabs, tab], activeTabId: tab.id, error: null })
  },

  // v0.5.1: renombrar desde el Explorador — la pestaña conserva contenido,
  // dirty y kind (imágenes); solo cambian id, título e idioma por extensión
  renameTabPath: (oldPath, newPath) => {
    // B-11: el árbol entrega '\' y la pestaña pudo crearse con '/' — mismo
    // archivo, distinta forma. Se resuelve con clave canónica y el timer de
    // auto-guardado se cancela con el id REAL de la pestaña
    const target = get().tabs.find((t) => samePath(t.id, oldPath))
    if (!target) return
    cancelAutoSaveTimer(target.id)
    // LSP (Fase 3): el uri cambió — didClose del viejo + didOpen del nuevo
    void lspCloseFile(target.id)
    void lspOpenFile(newPath, target.content)
    const newTitle = newPath.split(/[\\/]/).pop() ?? newPath
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === target.id
          ? {
              ...tab,
              id: newPath,
              title: newTitle,
              language: tab.kind === 'image' ? tab.language : getLanguageFromPath(newPath),
            }
          : tab,
      ),
      activeTabId: state.activeTabId === target.id ? newPath : state.activeTabId,
    }))
  },

  // Menú Archivo → Save As: escribe en la nueva ruta y reemplaza la pestaña
  saveTabAs: async (id, newPath) => {
    const tab = get().tabs.find((t) => samePath(t.id, id))
    if (!tab) return
    cancelAutoSaveTimer(tab.id)
    try {
      // Save As puede apuntar fuera del workspace: comando de usuario
      if (isUserPath(newPath)) {
        await writeFileUser(newPath, tab.content)
      } else {
        await fsWriteFile(newPath, tab.content)
      }
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === tab.id
            ? {
                ...t,
                id: newPath,
                title: newPath.split(/[\\/]/).pop() ?? newPath,
                language: getLanguageFromPath(newPath),
                isDirty: false,
                savedContent: tab.content,
              }
            : t,
        ),
        activeTabId: state.activeTabId === tab.id ? newPath : state.activeTabId,
        error: null,
      }))
      // B-05: los checkpoints de Time Travel registrados bajo la ruta vieja
      // siguen al archivo tras un Save As (la pestaña cambia de id/ruta)
      useAgentStore.getState().renameCheckpointPaths(id, newPath, false)
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) })
    }
  },

  saveTab: async (id, opts) => {
    const tab = get().tabs.find((t) => samePath(t.id, id))
    if (!tab) return
    // Pestañas sin título: no hay ruta en disco (su id es un nombre relativo
    // que el backend rechaza) → se fuerza el diálogo Save As
    if (id.startsWith('untitled-')) {
      const newPath = await pickSaveFile(tab.title)
      if (newPath) await get().saveTabAs(id, newPath)
      return
    }
    // M12 (v0.3.1): captura el contenido al iniciar; tras escribir NO cancela
    // un timer programado durante la escritura (esos keystrokes se perderían)
    // y solo limpia isDirty si el contenido no volvió a cambiar
    const contentAtSave = tab.content
    try {
      // B-03 (solo auto-guardado): si el archivo cambió en disco desde la
      // última sincronización, NO se pisa el cambio externo — la pestaña
      // sigue dirty y el usuario decide (Ctrl+S fuerza su versión)
      if (opts?.auto === true && tab.savedContent !== undefined) {
        const disk = isUserPath(tab.id)
          ? await readFileUser(tab.id)
          : await useWorkspaceStore.getState().readFile(tab.id)
        if (disk !== tab.savedContent) {
          set({ error: tSync('editor.saveConflict') })
          return
        }
      }
      if (isUserPath(tab.id)) {
        await writeFileUser(tab.id, tab.content)
      } else {
        await fsWriteFile(tab.id, tab.content)
      }
      const current = get().tabs.find((t) => t.id === tab.id)
      if (current && current.content === contentAtSave) {
        set((state) => ({
          tabs: state.tabs.map((t) =>
            t.id === tab.id ? { ...t, isDirty: false, savedContent: contentAtSave } : t,
          ),
          error: null,
        }))
      }
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) })
    }
  },

  reloadExternally: async (path, force = false) => {
    // B-11: el watcher/rollback pasa la ruta del backend ('\'); la pestaña
    // pudo crearse con '/' — mismo archivo, distinta forma
    const tab = get().tabs.find((t) => samePath(t.id, path))
    if (!tab) return
    if (!force && tab.isDirty) return
    try {
      // Imágenes: re-leer el binario y reconstruir el data URL
      if (tab.kind === 'image') {
        const base64 = await readFileBase64(path)
        const dataUrl = `data:${imageMime(path)};base64,${base64}`
        set((state) => ({
          tabs: state.tabs.map((t) =>
            t.id === path && t.dataUrl !== dataUrl ? { ...t, dataUrl } : t,
          ),
        }))
        return
      }
      const content = isUserPath(path)
        ? await readFileUser(path)
        : await useWorkspaceStore.getState().readFile(path)
      set((state) => ({
        tabs: state.tabs.map((t) =>
          t.id === tab.id && t.content !== content
            ? { ...t, content, isDirty: false, savedContent: content }
            : t,
        ),
      }))
    } catch {
      if (force) {
        // Recarga forzada de un archivo que ya no existe (p. ej. rollback de
        // un archivo creado por el agente): la pestaña se cierra
        get().closeTab(path)
      }
      // Sin force la pestaña queda como está (borrado externo)
    }
  },

  cancelAutoSave: (id) => {
    // B-11: rollback pasa la ruta del backend; el timer vive bajo el id real
    const target = get().tabs.find((t) => samePath(t.id, id))
    cancelAutoSaveTimer(target ? target.id : id)
  },

  insertAtCursor: (text) => {
    const activeTabId = get().activeTabId
    const tab = get().tabs.find((t) => t.id === activeTabId)
    if (!activeTabId || !tab) return
    // Las imágenes no se editan: el atajo de insertar no aplica
    if (tab.kind === 'image') return

    const editor = getEditorInstance()
    if (editor) {
      const selection = editor.getSelection()
      if (selection) {
        // executeEdits dispara el onChange del Editor → updateContent marca isDirty
        editor.executeEdits('aether-insert', [{ range: selection, text }])
        return
      }
    }
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === activeTabId ? { ...t, content: `${t.content}\n${text}`, isDirty: true } : t,
      ),
    }))
  },
}))