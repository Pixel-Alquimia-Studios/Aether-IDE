export interface EditorTab {
  /** Identificador único = ruta del archivo */
  id: string
  title: string
  /** Contenido actual (puede diferir del disco si está modificado) */
  content: string
  language: string
  isDirty: boolean
  /** Tipo de tab: texto (Monaco) o imagen (visualizador). Default: text */
  kind?: 'text' | 'image'
  /** Data URL de la imagen (solo kind === 'image') */
  dataUrl?: string
  /** Último contenido conocido en disco (B-03: detección de conflictos del
   *  auto-guardado). undefined = baseline desconocida (sin chequeo) */
  savedContent?: string
}
