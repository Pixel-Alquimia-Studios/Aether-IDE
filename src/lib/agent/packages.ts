import { invoke } from '@tauri-apps/api/core'

import { READ_ONLY_RULES, SUBAGENTS, type SubagentDef } from '@/lib/agent/subagents'

/**
 * Paquetes instalables (v0.5.0, Paso 6): skills/subagentes que viven en
 * `appDataDir/packages/<id>/` y se cargan EN RUNTIME (los built-ins son
 * compile-time). Los agentes de paquete son de SOLO LECTURA por diseño:
 * el system prompt SIEMPRE lleva READ_ONLY_RULES antepuesto y nunca se les
 * ofrecen herramientas mutadoras (hard-deny del runTool).
 *
 * Built-ins primero: si un paquete intenta registrar un slash que ya
 * existe (/qa, /security, /audit, /ux), el paquete pierde y se avisa.
 */

export interface InstalledPackage {
  /** `ecc:<nombre>` — prefijo reservado a paquetes externos */
  id: string
  name: string
  description: string
  version: string
  minAppVersion?: string
}

interface AgentMd {
  name: string
  emoji: string
  slash: string
  description: string
  category: string
  body: string
}

let installedCache: InstalledPackage[] = []
let packageSubagentsCache: SubagentDef[] = []
/** Inventario de skills de paquetes (lazy — alimenta search_skills/read_skill) */
let skillIndexCache: PackageSkillIndexEntry[] = []
let refreshInFlight: Promise<void> | null = null

/** Entrada del índice de skills de paquetes (solo metadatos, sin cuerpo) */
export interface PackageSkillIndexEntry {
  packageId: string
  /** Ruta relativa dentro del paquete: skills/<nombre>.md */
  path: string
  name: string
  description: string
}

/** Puro: extrae name/description del frontmatter de un skill de paquete */
function parseSkillFrontmatter(raw: string): { name: string; description: string } | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)
  if (!match) return null
  const header = match[1]
  const name = /^name:\s*"?(.+?)"?\s*$/m.exec(header)?.[1]?.trim()
  const description = /^description:\s*"?(.+?)"?\s*$/m.exec(header)?.[1]?.trim() ?? ''
  return { name: name ?? '', description }
}

/** Puro: parsea el .md de un agente de paquete (frontmatter + cuerpo) */
export function parseAgentMd(raw: string, fallbackName: string): AgentMd | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw)
  if (!match) return null
  const [, header, body] = match
  const grab = (key: string): string | undefined =>
    new RegExp(`^${key}:\\s*"?(.+?)"?\\s*$`, 'm').exec(header)?.[1]?.trim()
  const slash = grab('slash')
  if (!slash || !/^[a-z0-9-]{1,32}$/.test(slash)) return null
  return {
    name: grab('name') ?? fallbackName,
    emoji: grab('emoji') ?? '📦',
    slash,
    description: grab('description') ?? '',
    category: grab('category') ?? 'general',
    body: body.trim(),
  }
}

/**
 * Carga los paquetes instalados y registra sus agentes. Se llama en el
 * arranque (diferido a idle) y tras instalar/desinstalar (Paso 8). Sin
 * backend o con error transitorio: la caché anterior se mantiene.
 */
export async function refreshInstalledPackages(): Promise<void> {
  if (refreshInFlight) return refreshInFlight
  refreshInFlight = (async () => {
    try {
      const installed = await invoke<InstalledPackage[]>('packages_list_installed')
      installedCache = installed
      const defs: SubagentDef[] = []
      const skillIndex: PackageSkillIndexEntry[] = []
      // Los built-ins ganan SIEMPRE: sus slashes están reservados
      const seen = new Set(SUBAGENTS.map((s) => s.slash))
      for (const pkg of installed) {
        let files: string[]
        try {
          files = await invoke<string[]>('packages_list_files', { id: pkg.id })
        } catch {
          console.warn(`[aether] paquete '${pkg.id}' ilegible — saltado`)
          continue
        }
        for (const rel of files.filter((f) => f.startsWith('agents/'))) {
          try {
            const raw = await invoke<string>('packages_read_file', { id: pkg.id, relPath: rel })
            const parsed = parseAgentMd(raw, rel)
            if (!parsed) {
              console.warn(`[aether] '${pkg.id}/${rel}' sin frontmatter válido — saltado`)
              continue
            }
            if (seen.has(`/${parsed.slash}`)) {
              console.warn(
                `[aether] el paquete ${pkg.id} intenta registrar /${parsed.slash} (ya existe) — ignorado: los built-ins no se sobrescriben`,
              )
              continue
            }
            seen.add(`/${parsed.slash}`)
            const agentBody = parsed.body
            defs.push({
              id: `${pkg.id}/${parsed.slash}`,
              slash: `/${parsed.slash}`,
              botName: parsed.name,
              emoji: parsed.emoji,
              name: parsed.name,
              description: parsed.description || `Agente del paquete ${pkg.name}`,
              category: parsed.category,
              systemPrompt: (_langs) =>
                [agentBody, READ_ONLY_RULES]
                  .filter((part) => part.trim().length > 0)
                  .join('\n\n'),
            })
          } catch {
            continue
          }
        }
        // Inventario de skills (SOLO metadatos — el cuerpo se lee on-demand
        // por read_skill; con 311 skills el system prompt no crece)
        for (const rel of files.filter((f) => f.startsWith('skills/'))) {
          try {
            const raw = await invoke<string>('packages_read_file', { id: pkg.id, relPath: rel })
            const fm = parseSkillFrontmatter(raw)
            if (!fm) continue
            skillIndex.push({
              packageId: pkg.id,
              path: rel,
              name: fm.name || rel.replace(/^skills\//, '').replace(/\.md$/, ''),
              description: fm.description,
            })
          } catch {
            continue
          }
        }
      }
      packageSubagentsCache = defs
      skillIndexCache = skillIndex
      console.info(
        `[aether] paquetes instalados: ${installed.length} — agentes extra: ${defs.length} — skills indexadas: ${skillIndex.length}`,
      )
    } catch {
      // Sin backend (dev en navegador) o error transitorio
    } finally {
      refreshInFlight = null
    }
  })()
  return refreshInFlight
}

/** Paquetes instalados (caché sincronizada por refreshInstalledPackages) */
export function getInstalledPackages(): InstalledPackage[] {
  return installedCache
}

/** Agentes de paquetes registrados (built-ins ganan siempre) */
export function getPackageSubagents(): SubagentDef[] {
  return packageSubagentsCache
}

/** Índice de skills de paquetes (SOLO metadatos: nombre + descripción).
 *  El CUERPO jamás se inyecta al system prompt: read_skill lo trae
 *  on-demand — con 311 skills el presupuesto queda intacto. */
export function getPackageSkillIndex(): PackageSkillIndexEntry[] {
  return skillIndexCache
}
