import pkg from '../../../package.json'

import { AetherMark } from '@/components/shared/AetherMark'
import { useT } from '@/lib/i18n'
import { useUpdaterStore } from '@/stores/updaterStore'

const REPO_URL = 'https://github.com/Pixel-Alquimia-Studios/Aether-IDE'
const RELEASES_URL = `${REPO_URL}/releases`
const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`

/**
 * Sección "Acerca de" (v0.5.0): versión actual + comprobación MANUAL de
 * actualizaciones (el arranque ya comprueba solo, Fase G). El resultado del
 * check vive en updaterStore — si hay update, el botón "Actualizar ahora"
 * abre el MISMO UpdateOverlay que el arranque (una sola fuente de verdad).
 *
 * Los enlaces van como TEXTO PLANO (seleccionable): el app no registra el
 * plugin opener/shell y abrir URLs externas desde el webview no está
 * permitido — pendiente de decidir si se añade el plugin.
 */
export function AboutSection() {
  const t = useT()
  const status = useUpdaterStore((s) => s.status)
  const lastError = useUpdaterStore((s) => s.lastError)
  const availableUpdate = useUpdaterStore((s) => s.availableUpdate)
  const runCheck = useUpdaterStore((s) => s.runCheck)
  const setOverlayOpen = useUpdaterStore((s) => s.setOverlayOpen)

  const checking = status === 'checking'

  return (
    <div className="flex-1 overflow-y-auto p-6">
      {/* Marca + versión */}
      <section className="flex items-center gap-3">
        <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-gradient-to-br from-aether-accent/30 to-aether-accent/5 text-2xl text-aether-accent shadow-[0_0_14px_rgba(167,139,250,0.3)]">
          <AetherMark size={32} variant="gradient" />
        </div>
        <div>
          <h2 className="text-[16px] font-semibold text-aether-text-strong">Aether IDE</h2>
          <p className="text-[13px] text-aether-text-dim">{t('about.tagline')}</p>
        </div>
      </section>

      {/* Versión + comprobación de actualizaciones */}
      <section className="mt-6">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
          {t('about.version')}
        </label>
        <div className="mt-2 flex items-center gap-3">
          <span className="rounded border border-aether-border bg-aether-bg px-3 py-1.5 font-mono text-[13px] text-aether-text">
            v{pkg.version}
          </span>
          <button
            onClick={() => void runCheck(false)}
            disabled={checking}
            className={`rounded border px-3 py-1.5 text-[12px] font-medium transition-colors ${
              checking
                ? 'cursor-wait border-aether-border text-aether-text-dim'
                : 'border-aether-accent/50 text-aether-accent hover:bg-aether-accent/10'
            }`}
          >
            {checking ? `⏳ ${t('about.checking')}` : `↻ ${t('about.checkUpdates')}`}
          </button>
        </div>

        {/* Resultado de la comprobación manual */}
        {status === 'up-to-date' && (
          <p className="mt-3 text-[13px] text-aether-success">✓ {t('about.upToDate')}</p>
        )}
        {status === 'available' && availableUpdate && (
          <div className="mt-3 rounded border border-emerald-500/40 bg-emerald-500/10 p-3">
            <p className="text-[13px] font-medium text-aether-success">
              ⬆ {t('about.available')}{' '}
              <span className="font-mono font-bold">v{availableUpdate.version}</span>
            </p>
            <button
              onClick={() => setOverlayOpen(true)}
              className="mt-2 rounded bg-gradient-to-br from-aether-accent to-aether-accent-strong px-3 py-1.5 text-[12px] font-medium text-white transition-shadow hover:shadow-[0_0_14px_rgba(167,139,250,0.4)]"
            >
              {t('about.updateNow')}
            </button>
          </div>
        )}
        {status === 'error' && (
          <p className="mt-3 text-[13px] text-aether-danger">
            ✕ {t('about.checkFailed')}
            {lastError && (
              <span className="mt-1 block font-mono text-[11px] text-aether-text-dim">
                {lastError}
              </span>
            )}
          </p>
        )}
        {status === 'idle' && (
          <p className="mt-3 text-[12px] text-aether-text-dim">{t('about.autoHint')}</p>
        )}
      </section>

      {/* Enlaces (texto plano — sin plugin opener las URLs no son clicables) */}
      <section className="mt-6">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
          {t('about.links')}
        </label>
        <dl className="mt-2 space-y-1.5 text-[13px]">
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 text-aether-text-dim">{t('about.repo')}</dt>
            <dd className="truncate font-mono text-[12px] text-aether-text select-all" title={REPO_URL}>
              {REPO_URL}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 text-aether-text-dim">{t('about.releases')}</dt>
            <dd className="truncate font-mono text-[12px] text-aether-text select-all" title={RELEASES_URL}>
              {RELEASES_URL}
            </dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-28 shrink-0 text-aether-text-dim">{t('about.license')}</dt>
            <dd className="truncate font-mono text-[12px] text-aether-text select-all" title={LICENSE_URL}>
              {LICENSE_URL}
            </dd>
          </div>
        </dl>
      </section>

      <p className="mt-8 text-[12px] text-aether-text-dim">{t('about.studio')}</p>
    </div>
  )
}
