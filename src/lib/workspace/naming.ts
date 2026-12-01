// B-07/B-13: reglas de Windows para NOMBRES NUEVOS de archivos/carpetas
// (crear con el botón + o renombrar desde el Explorador).
// Módulo PURO — sin zustand ni tauri — testeable con Node directo.
// Espejo del backend (validate_new_name en commands.rs), que es la fuente
// de verdad: esto valida antes de llamarlo para dar error inline.

const WINDOWS_RESERVED = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`),
])

export type NameCheck = 'ok' | 'invalid' | 'reserved'

/** Valida un nombre nuevo con las reglas de Windows */
export function validateNewName(name: string): NameCheck {
  if (!name || /[/\\:<>|?*"]/.test(name)) return 'invalid'
  // Windows recorta puntos/espacios finales y rompe referencias
  if (/[. ]$/.test(name)) return 'invalid'
  // El stem (antes del primer punto) no puede ser reservado: con.txt, nul.md…
  const stem = (name.split('.')[0] ?? '').toUpperCase()
  if (WINDOWS_RESERVED.has(stem)) return 'reserved'
  return 'ok'
}
