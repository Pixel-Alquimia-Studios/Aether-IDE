import { useEffect, useRef, useState } from 'react'

/**
 * Vista previa de HTML aislada (v0.7.0, Fase 5).
 *
 * Renderiza un archivo .html del workspace dentro de un <iframe> con
 * sandbox="allow-scripts" para que el HTML ejecute JS pero SIN acceso a
 * la API de Tauri (window.__TAURI__ no existe dentro del iframe),
 * filesystem ni navegación externa no autorizada.
 *
 * Se auto-recarga cuando el archivo cambia (usa el evento 'file-changed'
 * del watcher del workspace o re-lee bajo demanda).
 */

interface HtmlPreviewProps {
  path: string
  content: string
}


export function HtmlPreview({ content }: HtmlPreviewProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [error, setError] = useState<string | null>(null)

  // Inyectar el contenido en el iframe sandboxed
  useEffect(() => {
    const iframe = iframeRef.current
    if (!iframe) return

    const doc = iframe.contentDocument || iframe.contentWindow?.document
    if (!doc) {
      setError('No se pudo acceder al iframe')
      return
    }

    doc.open()
    doc.write(content)
    doc.close()
  }, [content])

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {error && (
        <div className="p-3 bg-red-500/10 border border-red-500/40 text-aether-danger text-[12px]">
          {error}
        </div>
      )}
      <iframe
        ref={iframeRef}
        className="flex h-full w-full"
        // sandbox="allow-scripts": permite JS pero deshabilita:
        // - ventanas emergentes, formularios, scripts de navegación externa
        // - acceso a cookies/localStorage del origen principal
        // - envío de formularios, redirecciones automáticas
        sandbox="allow-scripts"
        // Importante: deshabilitar características de navegación inseguras
        referrerPolicy="no-referrer"
      />
    </div>
  )
}
