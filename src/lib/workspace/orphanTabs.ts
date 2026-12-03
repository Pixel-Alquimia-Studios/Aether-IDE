// B-12 (v0.6.0): pestañas huérfanas tras refreshTree — un archivo borrado
// externamente (por el agente, otro editor o el SO) dejaba su pestaña
// abierta para siempre apuntando a un archivo inexistente.
// Módulo PURO y sin dependencias — testeable con Node directo.

import type { FileNode } from '@/types/workspace'
import { normalizePathKey } from './naming.ts'

/** Claves canónicas (normalizePathKey) de TODOS los archivos del árbol */
export function collectFilePathKeys(nodes: FileNode[], out = new Set<string>()): Set<string> {
  for (const n of nodes) {
    if (n.kind === 'file') out.add(normalizePathKey(n.path))
    if (n.children) collectFilePathKeys(n.children, out)
  }
  return out
}

export interface TabLike {
  id: string
  isDirty: boolean
}

/**
 * Ids ORIGINALES de las pestañas cuyo archivo ya no existe en el árbol.
 * - Las pestañas dirty NUNCA son huérfanas (guardan edición del usuario:
 *   cerrarlas perdería datos — el usuario decide su destino)
 * - Las pestañas fuera del workspace tampoco (no salen del árbol)
 */
export function findOrphanTabs(
  tabs: TabLike[],
  treeFileKeys: Set<string>,
  root: string,
): string[] {
  const orphans: string[] = []
  const rootKey = normalizePathKey(root)
  for (const tab of tabs) {
    if (tab.isDirty) continue
    const key = normalizePathKey(tab.id)
    if (key === rootKey) continue // la propia raíz nunca es un archivo
    const inside = key.startsWith(`${rootKey}/`)
    if (!inside) continue
    if (!treeFileKeys.has(key)) orphans.push(tab.id)
  }
  return orphans
}
