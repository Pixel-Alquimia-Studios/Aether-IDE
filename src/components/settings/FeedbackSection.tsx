import { useEffect, useMemo, useState } from 'react'

import { invoke } from '@tauri-apps/api/core'
import { useT } from '@/lib/i18n'

/**
 * Recomendaciones → Discord (Fase 4, v0.6.0).
 *
 * - SOLO texto plano: sanitización en frontend y backend (sin adjuntos, sin
 *   caracteres de control), tope 2000 chars con contador visible
 * - El botón de envío se habilita solo con conexión a internet
 *   (navigator.onLine + eventos online/offline)
 * - El webhook vive en el backend (env var o appData — jamás en el repo ni
 *   en el frontend); cooldown anti-spam de 5 min en Rust
 */

const MAX_CHARS = 2000

/** Solo texto plano: elimina caracteres de control (salvo salto de línea) */
function sanitize(text: string): string {
  return text
    .split('')
    .filter((c) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(c))
    .join('')
}

export function FeedbackSection() {
  const t = useT()
  const [text, setText] = useState('')
  const [online, setOnline] = useState<boolean>(() => navigator.onLine)
  const [sending, setSending] = useState(false)
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; message: string } | null>(null)

  // Conexión a internet: el botón solo se habilita online (eventos del SO)
  useEffect(() => {
    const goOnline = (): void => setOnline(true)
    const goOffline = (): void => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])

  const remaining = useMemo(() => MAX_CHARS - text.length, [text])
  const canSend = online && !sending && text.trim().length > 0 && remaining >= 0

  const send = async (): Promise<void> => {
    if (!canSend) return
    setSending(true)
    setStatus(null)
    try {
      await invoke('send_feedback', { text: sanitize(text) })
      setStatus({ kind: 'ok', message: t('settings.feedbackSent') })
      setText('')
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <h2 className="text-[14px] font-semibold text-aether-text">{t('settings.feedbackTitle')}</h2>
      <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-aether-text-dim">
        {t('settings.feedbackDescription')}
      </p>

      <div className="mt-4 max-w-xl">
        <textarea
          value={text}
          onChange={(e) => setText(sanitize(e.target.value).slice(0, MAX_CHARS))}
          maxLength={MAX_CHARS}
          rows={8}
          placeholder={t('settings.feedbackPlaceholder')}
          className="w-full resize-y rounded border border-aether-border bg-aether-bg px-3 py-2 font-sans text-[13px] leading-relaxed text-aether-text outline-none focus:border-aether-accent"
        />
        <div className="mt-1 flex items-center justify-between text-[11px] text-aether-text-dim">
          <span>{t('settings.feedbackPlainText')}</span>
          <span className={remaining < 100 ? 'text-aether-warning' : undefined}>
            {text.length} / {MAX_CHARS}
          </span>
        </div>

        <div className="mt-3 flex items-center gap-3">
          <button
            onClick={() => void send()}
            disabled={!canSend}
            className="rounded bg-gradient-to-br from-emerald-600 to-emerald-500 px-4 py-1.5 text-[12px] font-medium text-white transition-shadow hover:shadow-[0_0_12px_rgba(16,185,129,0.4)] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
          >
            {sending ? `⏳ ${t('settings.feedbackSending')}` : `📨 ${t('settings.feedbackSend')}`}
          </button>
          {!online && (
            <span className="text-[11px] text-aether-warning">{t('settings.feedbackOffline')}</span>
          )}
        </div>

        {status && (
          <p
            className={`mt-3 rounded border px-2 py-1 text-[12px] ${
              status.kind === 'ok'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-aether-success'
                : 'border-red-500/40 bg-red-500/10 text-aether-danger'
            }`}
          >
            {status.kind === 'ok' ? '✓ ' : '✕ '}
            {status.message}
          </p>
        )}

        <p className="mt-4 max-w-xl text-[11px] leading-relaxed text-aether-text-dim">
          {t('settings.feedbackPrivacy')}
        </p>
      </div>
    </div>
  )
}
