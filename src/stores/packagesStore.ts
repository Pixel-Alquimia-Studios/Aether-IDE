import { create } from 'zustand'
import { invoke } from '@tauri-apps/api/core'

import { getInstalledPackages, refreshInstalledPackages, type InstalledPackage } from '@/lib/agent/packages'

/**
 * Estado de la sección Ajustes → Paquetes (v0.5.0, Paso 8).
 *
 * El catálogo SOLO existe tras `packages_catalog_refresh` (Rust), que
 * descarga index.json + firma y VERIFICA minisign con la clave pública
 * embebida: si la firma falla, el catálogo no se carga y la instalación
 * queda bloqueada (catálogo sin verificar = no confiable).
 */

export interface CatalogEntry {
  id: string
  name: string
  description: string
  version: string
  url: string
  sha256: string
  sizeBytes?: number
}

export type CatalogStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface BusyState {
  phase: 'downloading' | 'verifying' | 'installing'
  pct: number
}

interface PackagesState {
  catalog: CatalogEntry[]
  catalogStatus: CatalogStatus
  catalogError: string | null
  /** Última verificación exitosa (ISO) — "Catálogo verificado" */
  catalogVerifiedAt: string | null
  installed: InstalledPackage[]
  /** Progreso de instalación/desinstalación por id */
  busy: Record<string, BusyState | null>
  /** Error de la última acción por id */
  errors: Record<string, string | null>

  refreshCatalog: () => Promise<void>
  refreshInstalled: () => Promise<void>
  install: (id: string) => Promise<void>
  uninstall: (id: string) => Promise<void>
  setProgress: (id: string, phase: string, pct: number) => void
}

export const usePackagesStore = create<PackagesState>()((set, get) => ({
  catalog: [],
  catalogStatus: 'idle',
  catalogError: null,
  catalogVerifiedAt: null,
  installed: [],
  busy: {},
  errors: {},

  refreshCatalog: async () => {
    if (get().catalogStatus === 'loading') return
    set({ catalogStatus: 'loading', catalogError: null })
    try {
      const catalog = await invoke<CatalogEntry[]>('packages_catalog_refresh')
      set({
        catalog,
        catalogStatus: 'ready',
        catalogVerifiedAt: new Date().toISOString(),
      })
    } catch (e) {
      // Sin firma válida el catálogo NO se actualiza: lo anterior (verificado
      // en su momento) se conserva; si nunca hubo, la instalación queda
      // bloqueada por catálogo vacío.
      set({
        catalogStatus: 'error',
        catalogError: e instanceof Error ? e.message : String(e),
      })
    }
  },

  refreshInstalled: async () => {
    await refreshInstalledPackages()
    set({ installed: [...getInstalledPackages()] })
  },

  install: async (id) => {
    if (get().busy[id]) return
    set((s) => ({ busy: { ...s.busy, [id]: { phase: 'downloading', pct: 0 } }, errors: { ...s.errors, [id]: null } }))
    try {
      await invoke('packages_install', { id })
      // El loader runtime re-indexa agentes + skills (menú / y search_skills)
      await get().refreshInstalled()
    } catch (e) {
      set((s) => ({
        errors: { ...s.errors, [id]: e instanceof Error ? e.message : String(e) },
      }))
    } finally {
      set((s) => ({ busy: { ...s.busy, [id]: null } }))
    }
  },

  uninstall: async (id) => {
    if (get().busy[id]) return
    set((s) => ({ busy: { ...s.busy, [id]: { phase: 'installing', pct: 100 } }, errors: { ...s.errors, [id]: null } }))
    try {
      await invoke('packages_uninstall', { id })
      await get().refreshInstalled()
    } catch (e) {
      set((s) => ({
        errors: { ...s.errors, [id]: e instanceof Error ? e.message : String(e) },
      }))
    } finally {
      set((s) => ({ busy: { ...s.busy, [id]: null } }))
    }
  },

  setProgress: (id, phase, pct) =>
    set((s) => {
      const current = s.busy[id]
      if (!current) return s // acción ya terminó: ignorar evento tardío
      return { busy: { ...s.busy, [id]: { phase: phase as BusyState['phase'], pct } } }
    }),
}))
