// Comparación SemVer simple (v0.6.0): igual semántica que el backend
// (app_version_satisfies en commands_packages.rs) — tres números,
// componentes ausentes = 0, tolera prefijo 'v' y sufijos no numéricos
// (1.0.1-beta se compara como 1.0.1).
// Módulo PURO y sin dependencias — testeable con Node directo.

/** Parsea "v1.0.1" → [1, 0, 1]; inválidos → null */
export function parseSemVer(version: string): [number, number, number] | null {
  if (!version) return null
  const match = /^v?(\d+)[.-](\d+)(?:[.-](\d+))?/.exec(version.trim().toLowerCase())
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3] ?? '0')]
}

/** -1 si a < b, 0 si iguales, 1 si a > b */
export function compareSemVer(a: string, b: string): -1 | 0 | 1 {
  const pa = parseSemVer(a)
  const pb = parseSemVer(b)
  if (!pa || !pb) return 0 // fail-closed: versiones ilegibles = iguales
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i]! ? 1 : -1
  }
  return 0
}

/** ¿Hay actualización disponible? (catálogo estrictamente mayor que la instalada) */
export function isUpdateAvailable(catalogVersion: string, installedVersion: string): boolean {
  return compareSemVer(catalogVersion, installedVersion) === 1
}
