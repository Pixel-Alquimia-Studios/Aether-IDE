// Reglas de proyecto (v0.7.0, Fase 2): instrucciones por workspace
// declaradas por el REPOSITORIO — `.aether/rules.md` (nativo de Aether,
// prioridad) o `AGENTS.md` (estándar emergente). Se inyectan al system
// prompt del agente y de los subagentes.
// Módulo PURO y sin dependencias — testeable con Node directo.
//
// Seguridad: el contenido lo escribe el REPOSITORIO abierto — se trata como
// instrucciones de proyecto legítimas (mismo nivel que un Makefile), pero
// con límite de tamaño para no inflar el system prompt ni el cache.

export const PROJECT_RULES_FILES = ['.aether/rules.md', 'AGENTS.md'] as const

export const MAX_PROJECT_RULES_CHARS = 4000

/** ¿Qué archivo de reglas existe en la lista de rutas del workspace?
 *  Devuelve la ruta relativa ganadora (prioridad del array) o null */
export function pickRulesFile(
  workspaceFilePaths: ReadonlySet<string> | string[],
): string | null {
  for (const candidate of PROJECT_RULES_FILES) {
    const normalized = candidate.replace(/^\.\//, '')
    for (const p of workspaceFilePaths) {
      const norm = p.replace(/\\/g, '/').replace(/^\.\//, '')
      if (norm === normalized) return normalized
    }
  }
  return null
}

/** Normaliza las reglas: recorta espacios, límite de tamaño con marca de
 *  truncado, y elimina caracteres de control raros (conserva \n y \t) */
export function sanitizeProjectRules(raw: string): string {
  const cleaned = raw
    .split('')
    .filter((c) => c === '\n' || c === '\t' || (c >= ' ' && c !== '\u007F'))
    .join('')
    .trim()
  if (!cleaned) return ''
  if (cleaned.length <= MAX_PROJECT_RULES_CHARS) return cleaned
  return `${cleaned.slice(0, MAX_PROJECT_RULES_CHARS)}\n\n[… reglas truncadas a ${MAX_PROJECT_RULES_CHARS} caracteres …]`
}
