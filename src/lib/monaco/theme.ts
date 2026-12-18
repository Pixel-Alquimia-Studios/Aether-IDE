import type * as Monaco from 'monaco-editor'

// Tema "Aether Night" — paleta propia, más contraste que VS Code Dark+
function defineAetherDarkTheme(monaco: typeof Monaco): void {
  monaco.editor.defineTheme('aether-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '5d6078', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'c79bff', fontStyle: 'bold' },
      { token: 'keyword.control', foreground: 'c79bff' },
      { token: 'string', foreground: 'a8d97a' },
      { token: 'string.escape', foreground: 'e0af68' },
      { token: 'number', foreground: 'ff9e64' },
      { token: 'regexp', foreground: '7dd3fc' },
      { token: 'type', foreground: '4fd6e0' },
      { token: 'type.identifier', foreground: '4fd6e0' },
      { token: 'function', foreground: '82aaff' },
      { token: 'variable', foreground: 'e0e0e8' },
      { token: 'variable.predefined', foreground: 'f7768e' },
      { token: 'operator', foreground: '9dd6ff' },
      { token: 'tag', foreground: 'c79bff' },
      { token: 'attribute.name', foreground: '82aaff' },
      { token: 'attribute.value', foreground: 'a8d97a' },
      { token: 'delimiter', foreground: '89ddff' },
      { token: 'annotation', foreground: 'e0af68' },
    ],
    colors: {
      'editor.background': '#191a22',
      'editor.foreground': '#e0e0e8',
      'editorLineNumber.foreground': '#4a4d5e',
      'editorLineNumber.activeForeground': '#a78bfa',
      'editorCursor.foreground': '#a78bfa',
      'editor.selectionBackground': '#7c3aed55',
      'editor.inactiveSelectionBackground': '#7c3aed28',
      'editor.lineHighlightBackground': '#22232e80',
      'editor.lineHighlightBorder': '#00000000',
      'editorIndentGuide.background1': '#2c2d3a',
      'editorIndentGuide.activeBackground1': '#4a4d5e',
      'editorWidget.background': '#22232e',
      'editorWidget.border': '#363745',
      'editorSuggestWidget.background': '#22232e',
      'editorSuggestWidget.border': '#363745',
      'editorSuggestWidget.selectedBackground': '#7c3aed44',
      'editorHoverWidget.background': '#22232e',
      'editorHoverWidget.border': '#363745',
      'editorBracketMatch.background': '#a78bfa33',
      'editorBracketMatch.border': '#a78bfa88',
      'editorGutter.background': '#191a22',
      'editorError.foreground': '#f7768e',
      'editorWarning.foreground': '#e0af68',
      'scrollbarSlider.background': '#2c2d3aaa',
      'scrollbarSlider.hoverBackground': '#3a3c4caa',
      'scrollbarSlider.activeBackground': '#4a4d5eaa',
      'editorOverviewRuler.border': '#00000000',
      'editorGhostText.foreground': '#7c7e92',
    },
  })
}

// Tema "Aether Day" (v0.7.1) — claro de marca: mismo espíritu que aether-dark
// (keyword violeta, función azul, comentario gris itálico) con tonos
// oscurecidos para contraste sobre fondo claro. Base 'vs'.
function defineAetherLightTheme(monaco: typeof Monaco): void {
  monaco.editor.defineTheme('aether-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6a6d85', fontStyle: 'italic' },
      { token: 'keyword', foreground: '7c3aed', fontStyle: 'bold' },
      { token: 'keyword.control', foreground: '7c3aed' },
      { token: 'string', foreground: '0a7d32' },
      { token: 'string.escape', foreground: 'b45309' },
      { token: 'number', foreground: 'b45309' },
      { token: 'regexp', foreground: '0369a1' },
      { token: 'type', foreground: '0e7490' },
      { token: 'type.identifier', foreground: '0e7490' },
      { token: 'function', foreground: '1d4ed8' },
      { token: 'variable', foreground: '1d1e28' },
      { token: 'variable.predefined', foreground: 'dc2626' },
      { token: 'operator', foreground: '0369a1' },
      { token: 'tag', foreground: '7c3aed' },
      { token: 'attribute.name', foreground: '1d4ed8' },
      { token: 'attribute.value', foreground: '0a7d32' },
      { token: 'delimiter', foreground: '475569' },
      { token: 'annotation', foreground: 'b45309' },
    ],
    colors: {
      'editor.background': '#f7f7fb',
      'editor.foreground': '#1d1e28',
      'editorLineNumber.foreground': '#9a9cb0',
      'editorLineNumber.activeForeground': '#7c3aed',
      'editorCursor.foreground': '#7c3aed',
      'editor.selectionBackground': '#7c3aed40',
      'editor.inactiveSelectionBackground': '#7c3aed22',
      'editor.lineHighlightBackground': '#ece9f880',
      'editor.lineHighlightBorder': '#00000000',
      'editorIndentGuide.background1': '#e3e4ee',
      'editorIndentGuide.activeBackground1': '#c9cbd8',
      'editorWidget.background': '#ffffff',
      'editorWidget.border': '#d8d9e4',
      'editorSuggestWidget.background': '#ffffff',
      'editorSuggestWidget.border': '#d8d9e4',
      'editorSuggestWidget.selectedBackground': '#7c3aed33',
      'editorHoverWidget.background': '#ffffff',
      'editorHoverWidget.border': '#d8d9e4',
      'editorBracketMatch.background': '#7c3aed33',
      'editorBracketMatch.border': '#7c3aed88',
      'editorGutter.background': '#f7f7fb',
      'editorError.foreground': '#dc2626',
      'editorWarning.foreground': '#b45309',
      'scrollbarSlider.background': '#c9cbd8aa',
      'scrollbarSlider.hoverBackground': '#b9bbc9aa',
      'scrollbarSlider.activeBackground': '#a9abbd9a',
      'editorOverviewRuler.border': '#00000000',
      'editorGhostText.foreground': '#8a8ca0',
    },
  })
}

// Registra AMBOS temas al configurar Monaco — el selector de Apariencia
// cambia entre ellos con monaco.editor.setTheme (vía prop `theme` del
// <Editor /> de React, que reacciona al cambio).
export function defineAetherThemes(monaco: typeof Monaco): void {
  defineAetherDarkTheme(monaco)
  defineAetherLightTheme(monaco)
}
