// Fase 2 (v0.6.0): herramienta interactiva `ask_user` — la IA consulta al
// usuario cuando necesita aclarar requisitos o elegir entre enfoques.
// Módulo PURO y sin dependencias — testeable con Node directo.
//
// El flujo: runTool valida los argumentos aquí, bloquea el bucle del agente
// vía requestUserInput (agentStore) y el chat renderiza el STEPPER con las
// preguntas: botones de opciones + campo de texto libre SIEMPRE disponible.
//
// Dos formas de llamada (v0.6.0, stepper multi-pregunta):
// - { questions: [{ question, options }, …] } — varias preguntas de una vez
// - { question, options } — retrocompatibilidad (una sola pregunta)

/** Límites estrictos: la pregunta y las opciones viajan al modelo como
 *  resultado de la herramienta — sin tope, un modelo desbocado inflaría
 *  el contexto con opciones kilométricas */
export const MAX_QUESTION_CHARS = 500
export const MAX_OPTIONS = 6
export const MAX_OPTION_CHARS = 200
export const MAX_ANSWER_CHARS = 2000
/** Tope de preguntas por llamada: más de 5 preguntas seguidas es un
 *  cuestionario, no una aclaración — el modelo debe re-partir la tarea */
export const MAX_QUESTIONS = 5

export interface AskUserQuestion {
  question: string
  options: string[]
}

export type AskUserParse =
  | { ok: true; request: { questions: AskUserQuestion[] } }
  | { ok: false; error: string }

/** Normaliza la lista de opciones: strings no vacíos, dedupe case-insensitive,
 *  recorte y tope MAX_OPTIONS */
function normalizeOptions(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : []
  const options: string[] = []
  for (const item of list) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed) continue
    // Dedupe insensible a mayúsculas: dos opciones idénticas confunden
    if (options.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) continue
    options.push(trimmed)
    if (options.length >= MAX_OPTIONS) break
  }
  return options.map((o) => o.slice(0, MAX_OPTION_CHARS))
}

/** Normaliza UNA pregunta: exige question no vacía; opciones opcionales */
function normalizeQuestion(raw: unknown): AskUserQuestion | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const question = typeof record.question === 'string' ? record.question.trim() : ''
  if (!question) return null
  return {
    question: question.slice(0, MAX_QUESTION_CHARS),
    options: normalizeOptions(record.options),
  }
}

/** Valida y normaliza los argumentos de ask_user (fail-closed).
 *  Acepta la forma multi `questions[]` y, por retrocompatibilidad, la
 *  individual `{ question, options }`. Si llegan ambas, `questions` gana. */
export function parseAskUserArgs(args: Record<string, unknown> | undefined): AskUserParse {
  const raw = args ?? {}
  if (Array.isArray(raw.questions)) {
    const questions: AskUserQuestion[] = []
    for (const item of raw.questions) {
      const q = normalizeQuestion(item)
      if (q) questions.push(q)
      if (questions.length >= MAX_QUESTIONS) break
    }
    if (questions.length === 0) {
      return {
        ok: false,
        error: 'ERROR: "questions" de ask_user no contiene ninguna pregunta válida (cada item necesita "question").',
      }
    }
    return { ok: true, request: { questions } }
  }
  if (typeof raw.question === 'string' && raw.question.trim()) {
    const single = normalizeQuestion(raw)
    if (single) return { ok: true, request: { questions: [single] } }
  }
  return { ok: false, error: 'ERROR: falta "question" (o "questions") en los argumentos de ask_user.' }
}

/** Normaliza UNA respuesta del usuario (texto libre u opción clicada) */
export function sanitizeUserAnswer(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return '[El usuario no escribió respuesta]'
  return trimmed.slice(0, MAX_ANSWER_CHARS)
}

/** Respuesta que ve el modelo si el usuario detuvo la ejecución con la
 *  tarjeta abierta — el resolver NUNCA queda colgado (patrón C1) */
export const ASK_USER_STOPPED_ANSWER = '[El usuario detuvo la ejecución antes de responder]'
