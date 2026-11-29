/** Tipo de idioma compartido entre i18n y settings (sin importación circular) */
export type Language = 'es' | 'en' | 'pt-BR'

/** Idioma por defecto según el locale del SO (es-* → español latino) */
export function detectLanguage(): Language {
  if (typeof navigator === 'undefined') return 'en'
  const locale = navigator.language?.toLowerCase() ?? ''
  if (locale.startsWith('es')) return 'es'
  if (locale.startsWith('pt')) return 'pt-BR'
  return 'en'
}
