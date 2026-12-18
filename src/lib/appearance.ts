// Apariencia (v0.7.1): helpers PUROS de tema — sin importar stores (evita
// ciclos). uiStore, useSession y main.tsx los llaman para aplicar/persistir
// la preferencia; los componentes solo leen uiStore.editorPrefs.
//
// - applyThemeClass: alterna `.theme-light` en <html> (los tokens CSS de
//   index.css hacen el resto — ningún componente cambia de clases)
// - monacoThemeFor: nombre del tema Monaco registrado en setup.ts
// - xtermThemeFor: paleta de la terminal integrada por tema

export type ThemeMode = 'dark' | 'light'

/** Clase CSS que activa la paleta clara (index.css → .theme-light) */
export const THEME_LIGHT_CLASS = 'theme-light'

/** Temas Monaco registrados por defineAetherThemes() */
export type MonacoThemeName = 'aether-dark' | 'aether-light'

export function monacoThemeFor(mode: ThemeMode): MonacoThemeName {
  return mode === 'light' ? 'aether-light' : 'aether-dark'
}

/** Aplica la clase de tema al <html> (idempotente) */
export function applyThemeClass(mode: ThemeMode): void {
  document.documentElement.classList.toggle(THEME_LIGHT_CLASS, mode === 'light')
}

interface XtermTheme {
  background: string
  foreground: string
  cursor: string
  cursorAccent?: string
  selectionBackground: string
}

const XTERM_DARK: XtermTheme = {
  background: '#16161d',
  foreground: '#d4d4d8',
  cursor: '#a78bfa',
  selectionBackground: '#a78bfa44',
}

const XTERM_LIGHT: XtermTheme = {
  background: '#ffffff',
  foreground: '#1d1e28',
  cursor: '#7c3aed',
  selectionBackground: '#7c3aed33',
}

/** Paleta de xterm.js para el tema activo (Terminal integrada) */
export function xtermThemeFor(mode: ThemeMode): XtermTheme {
  return mode === 'light' ? XTERM_LIGHT : XTERM_DARK
}
