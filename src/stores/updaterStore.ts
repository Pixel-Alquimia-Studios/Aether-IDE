import { create } from 'zustand'
import { check, type Update } from '@tauri-apps/plugin-updater'

/**
 * Estado del actualizador compartido por dos puntos de entrada:
 * - El ARRANQUE (Fase G en App): terms-gated, diferido a idle, y si hay
 *   update abre el overlay solo. Los errores siguen SIENDO SILENCIOSOS
 *   (la app arranca igual sin red).
 * - El botón "Comprobar actualizaciones" de Ajustes → Acerca de: manual,
 *   muestra el resultado inline (al día / vX disponible / error).
 *
 * Un solo store evita dos `check()` concurrentes (arranque + manual) y
 * mantiene una única fuente de verdad para el objeto Update que consume
 * UpdateOverlay.
 */
export type UpdateStatus = 'idle' | 'checking' | 'available' | 'up-to-date' | 'error'

interface UpdaterState {
  /** Update disponible (del arranque o de una comprobación manual) */
  availableUpdate: Update | null
  /** Overlay de actualización abierto (lo renderiza App) */
  overlayOpen: boolean
  /** Resultado de la ÚLTIMA comprobación ('idle' = aún no se comprobó) */
  status: UpdateStatus
  /** Detalle técnico del error de la última comprobación manual */
  lastError: string | null

  /**
   * Comprueba actualizaciones. `auto=true` → arranque (errores silenciosos
   * y abre el overlay si hay update). `auto=false` → manual desde Acerca de
   * (el resultado queda en `status` para la UI; NO abre el overlay solo).
   */
  runCheck: (auto?: boolean) => Promise<void>
  setOverlayOpen: (open: boolean) => void
}

export const useUpdaterStore = create<UpdaterState>()((set, get) => ({
  availableUpdate: null,
  overlayOpen: false,
  status: 'idle',
  lastError: null,

  runCheck: async (auto = false) => {
    // Una comprobación en vuelo gana: no duplicamos la llamada (el plugin
    // pediría latest.json dos veces por nada)
    if (get().status === 'checking') return
    set({ status: 'checking' })
    try {
      const update = await check()
      if (update) {
        set({ availableUpdate: update, status: 'available' })
        // El arranque auto-abre el overlay (comportamiento de Fase G
        // preservado); el check manual muestra el resultado inline en Acerca de
        if (auto) set({ overlayOpen: true })
      } else {
        set({ status: 'up-to-date' })
      }
    } catch (e) {
      if (auto) {
        // Arranque: los errores siguen invisibles (la app funciona sin red)
        set({ status: 'idle' })
      } else {
        set({
          status: 'error',
          lastError: e instanceof Error ? e.message : String(e),
        })
      }
    }
  },

  setOverlayOpen: (open) => set({ overlayOpen: open }),
}))
