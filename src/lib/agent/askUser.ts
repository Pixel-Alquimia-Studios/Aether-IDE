// Fase 2 (v0.6.0): herramienta interactiva `ask_user` — la IA consulta al
// usuario cuando necesita aclarar requisitos o elegir entre enfoques.
// Módulo PURO y sin dependencias — testeable con Node directo.
//
// El flujo: runTool valida los argumentos aquí, bloquea el bucle del agente
// vía requestUserInput (agentStore) y el chat renderiza la tarjeta con
// botones de opciones + campo de texto libre SIEMPRE disponible.

/** Límites estrictos: la pregunta y las opciones viajan al modelo como
 *  resultado de la herramienta — sin tope, un modelo desbocado inflaría
 *  el contexto con opciones kilométricas */
export const MAX_QUESTION_CHARS = 500
export const MAX_OPTIONS = 6
export const MAX_OPTION_CHARS = 200
export const MAX_ANSWER_CHARS = 2000

export interface AskUserRequest {
  question: string
  options: string[]
}

export type AskUserParse =
  | { ok: true; request: AskUserRequest }
  | { ok: false; error: string }

/** Valida y normaliza los argumentos de ask_user (fail-closed) */
export function parseAskUserArgs(args: Record<string, unknown> | undefined): AskUserParse {
  const raw = args ?? {}
  const question = typeof raw.question === 'string' ? raw.question.trim() : ''
  if (!question) {
    return { ok: false, error: 'ERROR: falta "question" en los argumentos de ask_user.' }
  }
  const rawOptions = Array.isArray(raw.options) ? raw.options : []
  const options: string[] = []
  for (const item of rawOptions) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed) continue
    // Dedupe insensible a mayúsculas: dos opciones idénticas confunden
    if (options.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) continue
    options.push(trimmed)
    if (options.length >= MAX_OPTIONS) break
  }
  return {
    ok: true,
    request: {
      question: question.slice(0, MAX_QUESTION_CHARS),
      options: options.map((o) => o.slice(0, MAX_OPTION_CHARS)),
    },
  }
}

/** Normaliza la respuesta del usuario (texto libre u opción clicada) */
export function sanitizeUserAnswer(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return '[El usuario no escribió respuesta]'
  return trimmed.slice(0, MAX_ANSWER_CHARS)
}

/** Respuesta que ve el modelo si el usuario detuvo la ejecución con la
 *  pregunta pendiente — el resolver NUNCA queda colgado (patrón C1) */
export const ASK_USER_STOPPED_ANSWER = '[El usuario detuvo la ejecución antes de responder]'
