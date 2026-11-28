import type { PackageSkillIndexEntry } from '@/lib/agent/packages'

/**
 * Búsqueda BM25-lite sobre el índice de skills de paquetes (Paso 8):
 * mismo enfoque que el motor de design_search, pero autocontenido — el
 * corpus es pequeño (cientos de metadatos name+description) y no necesita
 * el armamento completo.
 *
 * Solo Lee METADATOS: el cuerpo del skill lo trae read_skill on-demand.
 */

const K1 = 1.5
const B = 0.75

/** Tokeniza para el índice: minúsculas, split no-alfanumérico, ≥2 chars */
function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2)
}

export interface ScoredSkill {
  packageId: string
  path: string
  name: string
  description: string
  score: number
}

/**
 * Busca skills por query (BM25 sobre name ×2 + description). `max` recorta
 * el ranking. Determinista: mismo índice + query → mismo orden.
 */
export function searchSkills(
  index: PackageSkillIndexEntry[],
  query: string,
  max = 5,
): ScoredSkill[] {
  const queryTokens = tokenize(query)
  if (queryTokens.length === 0 || index.length === 0) return []

  // Corpus: tokens por documento (name pesa ×2)
  const docs = index.map((entry) => {
    const tokens = [...tokenize(entry.name), ...tokenize(entry.name), ...tokenize(entry.description)]
    return { entry, tokens }
  })

  // IDF por token de la query
  const df = new Map<string, number>()
  for (const token of new Set(queryTokens)) {
    let n = 0
    for (const doc of docs) if (doc.tokens.includes(token)) n++
    df.set(token, n)
  }
  const N = docs.length
  const avgLen = docs.reduce((sum, d) => sum + d.tokens.length, 0) / N

  const scored: ScoredSkill[] = []
  for (const doc of docs) {
    const len = doc.tokens.length
    const tf = new Map<string, number>()
    for (const t of doc.tokens) tf.set(t, (tf.get(t) ?? 0) + 1)

    let score = 0
    for (const token of queryTokens) {
      const freq = tf.get(token) ?? 0
      if (freq === 0) continue
      const n = df.get(token) ?? 0
      const idf = Math.log((N - n + 0.5) / (n + 0.5) + 1)
      score +=
        (idf * freq * (K1 + 1)) / (freq + K1 * (1 - B + B * (len / avgLen)))
    }
    if (score > 0) {
      scored.push({
        packageId: doc.entry.packageId,
        path: doc.entry.path,
        name: doc.entry.name,
        description: doc.entry.description,
        score,
      })
    }
  }
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  return scored.slice(0, max)
}

/**
 * Resuelve un skill por nombre para read_skill: acepta el nombre tal cual,
 * el nombre de archivo (con o sin .md) o la ruta completa. Primero match
 * EXACTO, luego prefijo único.
 */
export function findSkillExact(
  index: PackageSkillIndexEntry[],
  nameOrPath: string,
): PackageSkillIndexEntry | null {
  const needle = nameOrPath.trim().toLowerCase()
  if (!needle) return null
  const normalized = needle.replace(/^skills\//, '').replace(/\.md$/, '')
  // exacto por nombre o ruta
  const exact = index.find(
    (s) =>
      s.name.toLowerCase() === normalized ||
      s.path.toLowerCase() === `skills/${normalized}.md` ||
      s.path.toLowerCase() === needle,
  )
  if (exact) return exact
  // prefijo único (permite abreviar: "accessib" → accessibility)
  const partial = index.filter((s) => s.name.toLowerCase().startsWith(normalized))
  return partial.length === 1 ? partial[0] : null
}
