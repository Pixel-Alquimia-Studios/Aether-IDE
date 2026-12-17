import { useEffect } from 'react'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { isTauri } from '@tauri-apps/api/core'

import { useT } from '@/lib/i18n'
import { isUpdateAvailable } from '@/lib/agent/semver'
import { usePackagesStore, type CatalogEntry } from '@/stores/packagesStore'

function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(n / 1024))} KB`
}

interface ProgressEvent {
  id: string
  phase: 'downloading' | 'verifying' | 'installing' | 'done'
  pct: number
}

/**
 * Sección "Paquetes" (v0.5.0, Paso 8): tarjetas del catálogo FIRMADO con
 * descarga con progreso real (eventos de Rust), estado instalado y
 * desinstalación. Sin catálogo verificado (firma inválida o sin conexión)
 * la instalación queda BLOQUEADA y se muestra el motivo.
 */
export function PackagesSection() {
  const t = useT()
  const catalog = usePackagesStore((s) => s.catalog)
  const catalogStatus = usePackagesStore((s) => s.catalogStatus)
  const catalogError = usePackagesStore((s) => s.catalogError)
  const catalogVerifiedAt = usePackagesStore((s) => s.catalogVerifiedAt)
  const installed = usePackagesStore((s) => s.installed)
  const busy = usePackagesStore((s) => s.busy)
  const errors = usePackagesStore((s) => s.errors)
  const refreshCatalog = usePackagesStore((s) => s.refreshCatalog)
  const refreshInstalled = usePackagesStore((s) => s.refreshInstalled)
  const install = usePackagesStore((s) => s.install)
  const uninstall = usePackagesStore((s) => s.uninstall)
  const setProgress = usePackagesStore((s) => s.setProgress)

  // Carga inicial: catálogo verificado + paquetes instalados
  useEffect(() => {
    void refreshCatalog()
    void refreshInstalled()
  }, [refreshCatalog, refreshInstalled])

  // Progreso real de descarga/instalación (eventos de Rust)
  useEffect(() => {
    if (!isTauri()) return
    let unlisten: UnlistenFn | null = null
    let cancelled = false
    void listen<ProgressEvent>('packages-progress', (event) => {
      const { id, phase, pct } = event.payload
      setProgress(id, phase, pct)
    }).then((u) => {
      if (cancelled) u()
      else unlisten = u
    })
    return () => {
      cancelled = true
      unlisten?.()
    }
  }, [setProgress])

  const entries = [...catalog].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="flex-1 overflow-y-auto p-6">
      {/* Estado del catálogo */}
      <section>
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
            {t('packages.catalog')}
          </label>
          <button
            onClick={() => void refreshCatalog()}
            disabled={catalogStatus === 'loading'}
            className="rounded border border-aether-accent/50 px-2.5 py-1 text-[11px] text-aether-accent transition-colors hover:bg-aether-accent/10 disabled:opacity-50"
          >
            {catalogStatus === 'loading' ? `⏳ ${t('packages.refreshing')}` : t('packages.refresh')}
          </button>
        </div>
        {catalogStatus === 'ready' && (
          <p className="mt-2 text-[12px] text-aether-success">✓ {t('packages.catalogReady')}</p>
        )}
        {catalogStatus === 'error' && (
          <div className="mt-2 rounded border border-red-500/40 bg-red-500/10 p-3">
            <p className="text-[12px] font-medium text-aether-danger">✕ {t('packages.catalogError')}</p>
            {catalogError && (
              <p className="mt-1 font-mono text-[11px] text-aether-text-dim">{catalogError}</p>
            )}
          </div>
        )}
        {catalogStatus === 'ready' && catalogVerifiedAt && (
          <p className="mt-1 text-[11px] text-aether-text-dim">
            {t('packages.verifiedAt').replace('{date}', new Date(catalogVerifiedAt).toLocaleString())}
          </p>
        )}
      </section>

      {/* Tarjetas de paquetes */}
      <section className="mt-6">
        {catalogStatus === 'ready' && entries.length === 0 && (
          <p className="text-[13px] text-aether-text-dim">{t('packages.empty')}</p>
        )}
        <div className="flex flex-col gap-3">
          {entries.map((entry) => (
            <PackageCard
              key={entry.id}
              entry={entry}
              installedVersion={installed.find((p) => p.id === entry.id)?.version}
              busyState={busy[entry.id] ?? null}
              error={errors[entry.id] ?? null}
              onInstall={() => void install(entry.id)}
              onUninstall={() => void uninstall(entry.id)}
            />
          ))}
        </div>
      </section>
    </div>
  )
}

function PackageCard({
  entry,
  installedVersion,
  busyState,
  error,
  onInstall,
  onUninstall,
}: {
  entry: CatalogEntry
  installedVersion: string | undefined
  busyState: { phase: 'downloading' | 'verifying' | 'installing'; pct: number } | null
  error: string | null
  onInstall: () => void
  onUninstall: () => void
}) {
  const t = useT()
  const isInstalled = installedVersion !== undefined
  // v0.6.0: ¿el catálogo ofrece una versión superior a la instalada?
  const updateAvailable =
    installedVersion !== undefined && isUpdateAvailable(entry.version, installedVersion)
  const phaseLabel =
    busyState?.phase === 'downloading'
      ? t('packages.downloading')
      : busyState?.phase === 'verifying'
        ? t('packages.verifying')
        : t('packages.installing')

  return (
    <div className="rounded-lg border border-aether-border bg-aether-bg/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-[14px] font-semibold text-aether-text-strong">{entry.name}</h3>
            <span className="rounded border border-aether-border px-1.5 py-0.5 font-mono text-[10px] text-aether-text-dim">
              v{entry.version}
            </span>
            {entry.sizeBytes !== undefined && (
              <span className="text-[11px] text-aether-text-dim">{formatBytes(entry.sizeBytes)}</span>
            )}
          </div>
          <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-aether-text-dim">
            {entry.description}
          </p>
        </div>

        <div className="shrink-0">
          {busyState ? (
            <div className="w-40">
              <div className="h-2 w-full overflow-hidden rounded-full bg-aether-hover">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-aether-accent-strong to-aether-accent transition-all"
                  style={{ width: `${busyState.phase === 'downloading' ? busyState.pct : 100}%` }}
                />
              </div>
              <p className="mt-1 text-center text-[10px] text-aether-text-dim">
                {phaseLabel}
                {busyState.phase === 'downloading' ? ` ${busyState.pct}%` : '…'}
              </p>
            </div>
          ) : isInstalled && updateAvailable ? (
            // v0.6.0: hay versión superior en el catálogo — botón primario de
            // actualización 1-clic (packages_install hace reemplazo limpio
            // verificando sha256/firma/minAppVersion) junto a Desinstalar
            <div className="flex flex-col items-end gap-1.5">
              <span className="text-[12px] text-aether-success">
                ✓ {t('packages.installed')} v{installedVersion}
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={onUninstall}
                  className="rounded border border-red-500/40 px-2.5 py-1 text-[11px] text-aether-danger transition-colors hover:bg-red-500/10"
                >
                  🗑️ {t('packages.uninstall')}
                </button>
                <button
                  onClick={onInstall}
                  className="rounded bg-gradient-to-br from-aether-accent-strong to-aether-accent px-3 py-1.5 text-[12px] font-medium text-white transition-shadow hover:shadow-[0_0_12px_rgba(124,58,237,0.4)]"
                >
                  ⬆ {t('packages.updateTo').replace('{version}', entry.version)}
                </button>
              </div>
            </div>
          ) : isInstalled ? (
            <div className="flex items-center gap-2">
              <span className="text-[12px] text-aether-success">
                ✓ {t('packages.installed')} {installedVersion !== entry.version ? `(${installedVersion})` : ''}
              </span>
              <button
                onClick={onUninstall}
                className="rounded border border-red-500/40 px-2.5 py-1 text-[11px] text-aether-danger transition-colors hover:bg-red-500/10"
              >
                🗑️ {t('packages.uninstall')}
              </button>
            </div>
          ) : (
            <button
              onClick={onInstall}
              className="rounded bg-gradient-to-br from-emerald-600 to-emerald-500 px-4 py-1.5 text-[12px] font-medium text-white transition-shadow hover:shadow-[0_0_12px_rgba(16,185,129,0.4)]"
            >
              ⬇ {t('packages.download')}
            </button>
          )}
        </div>
      </div>

      {error && (
        <p className="mt-2 rounded border border-red-500/40 bg-red-500/10 px-2 py-1 font-mono text-[11px] text-aether-danger">
          {error}
        </p>
      )}
    </div>
  )
}
