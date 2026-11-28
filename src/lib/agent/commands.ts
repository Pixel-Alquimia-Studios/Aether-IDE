// Registro de comandos del chat (fase E, v0.3.0): menú desplegable al
// escribir "/" en el input.
//
// v0.5.0 (Paso 6): UNIFICADO con subagents.ts — antes CHAT_COMMANDS
// duplicaba a mano los datos de SUBAGENTS (doble mantenimiento). Ahora el
// menú se DERIVA de los SubagentDef (built-ins + paquetes instalados), así
// que un agente nuevo de un paquete aparece solo en el menú.
import { getAllSubagents } from '@/lib/agent/subagents'

export interface ChatCommand {
  /** Nombre sin slash: 'qa' → se inserta "/qa " */
  name: string
  description: string
  emoji: string
  /** Clases Tailwind del avatar circular (color identitario) */
  avatarClass: string
  /** Texto exacto a insertar en el input al seleccionar */
  insert: string
  /** Id del paquete que lo registró (undefined = built-in) */
  packageId?: string
  /** Categoría temática (agentes de paquetes; core = built-ins) */
  category?: string
}

/** Color identitario de los built-ins; los de paquetes usan el violeta neutro */
const AVATAR_BY_BOT: Record<string, string> = {
  BugBot: 'bg-rose-500/15 shadow-[0_0_10px_rgba(244,63,94,0.25)]',
  SecBot: 'bg-emerald-500/15 shadow-[0_0_10px_rgba(16,185,129,0.25)]',
  AuditBot: 'bg-amber-500/15 shadow-[0_0_10px_rgba(245,158,11,0.25)]',
  UxBot: 'bg-violet-500/15 shadow-[0_0_10px_rgba(139,92,246,0.25)]',
}
const AVATAR_PACKAGE = 'bg-violet-500/10 shadow-[0_0_8px_rgba(139,92,246,0.2)]'

/** Deriva los comandos del menú "/" de los SubagentDef disponibles.
 *  Orden: built-ins ('core') primero, luego por categoría → nombre — con
 *  ~70 entradas de paquetes el menú queda agrupado, no revuelto. */
export function chatCommandsFor(defs: ReturnType<typeof getAllSubagents>): ChatCommand[] {
  return defs
    .map((def) => ({
      name: def.slash.replace(/^\//, ''),
      description: `${def.botName}: ${def.description}`,
      emoji: def.emoji,
      avatarClass: AVATAR_BY_BOT[def.botName] ?? AVATAR_PACKAGE,
      insert: def.slash,
      category: def.category ?? 'core',
      ...(def.id.includes('/') ? { packageId: def.id.split('/')[0] } : {}),
    }))
    .sort((a, b) => {
      if (a.category !== b.category) {
        if (a.category === 'core') return -1
        if (b.category === 'core') return 1
        return a.category!.localeCompare(b.category!)
      }
      return a.name.localeCompare(b.name)
    })
}

/** Comandos "/" ACTUALES: built-ins + los de paquetes instalados */
export function getChatCommands(): ChatCommand[] {
  return chatCommandsFor(getAllSubagents())
}
