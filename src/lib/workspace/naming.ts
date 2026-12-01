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

/** Clave canónica para COMPARAR rutas en Windows: sin prefijo \\?\,
 *  separadores unificados a /, sin barra final y en minúsculas (el FS de
 *  Windows es case-insensitive). SOLO para comparar: no usar para mostrar
 *  (pierde el casing original) ni para llamar al backend (Rust canonicaliza). */
export function normalizePathKey(path: string): string {
  if (!path) return ''
  let p = path.trim()
  // Prefijo de ruta extendida (Rust canonicalize devuelve \\?\C:\…)
  if (p.startsWith('\\\\?\\')) p = p.slice(4)
  // Separadores unificados (colapsa dobles, incluido UNC \\servidor\share)
  p = p.replace(/[\\/]+/g, '/')
  // Sin barra final: C:\ y C:/ normalizan igual (c:)
  p = p.replace(/\/+$/, '')
  return p.toLowerCase()
}

/** ¿Son la MISMA ruta? (B-11: ids de pestañas vs rutas del árbol de Rust —
 *  el botón + arma la ruta con '/' y el árbol la entrega con '\') */
export function samePath(a: string, b: string): boolean {
  return normalizePathKey(a) === normalizePathKey(b)
}
