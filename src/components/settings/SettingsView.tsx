import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

import { useT, type TranslationKey } from '@/lib/i18n'
import { saveCustomBaseUrl } from '@/lib/ai/api'
import { filterModels } from '@/lib/ai/modelFilter'
import { getHomeDir, getPermissions, isUnsafeWorkspace, setPermissions } from '@/lib/agent/permissions'
import { AboutSection } from '@/components/settings/AboutSection'
import { FeedbackSection } from '@/components/settings/FeedbackSection'
import { PackagesSection } from '@/components/settings/PackagesSection'
import { useSettingsStore } from '@/stores/settingsStore'
import { FONT_SIZE_MAX, FONT_SIZE_MIN, useUiStore } from '@/stores/uiStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import type { ProviderInfo } from '@/types/ai'

const MODALITY_LABELS: Record<string, string> = {
  text: 'Texto',
  image: 'Imagen',
  audio: 'Audio',
  video: 'Vídeo',
}

function formatTokens(n: number | null): string {
  if (n == null) return ''
  if (n >= 1_000_000) return `${n / 1_000_000}M`
  return `${Math.round(n / 1000)}k`
}

// Elementos focables para la trampa de foco del panel flotante
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Ajustes como PANEL FLOTANTE (v0.5.0): modal sobre el editor con backdrop
 * translúcido. Cierra con Esc, ✕ o clic fuera — pero si algún input declara
 * pendientes (`data-unsaved="true"`, p. ej. una API key escrita a medias)
 * pide confirmación antes de cerrar. Trampa de foco: el foco entra al panel
 * al abrir, cicla con Tab y se restaura al elemento que abrió.
 */
export function SettingsView() {
  // La sección vive en uiStore: el chat puede abrir Ajustes directamente en
  // 'providers' sin efectos ni setState síncronos
  const section = useUiStore((s) => s.settingsSection)
  const setSection = useUiStore((s) => s.setSettingsSection)
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen)
  const t = useT()
  const panelRef = useRef<HTMLDivElement>(null)
  const restoreRef = useRef<HTMLElement | null>(null)
  const [confirmClose, setConfirmClose] = useState(false)

  // Cierre con confirmación: los componentes marcan sus inputs pendientes con
  // data-unsaved="true" (comparado contra SU valor guardado — un input que
  // conserva la URL ya guardada NO es pendiente)
  const attemptClose = () => {
    if (panelRef.current?.querySelector('[data-unsaved="true"]')) {
      setConfirmClose(true)
      return
    }
    setConfirmClose(false)
    setSettingsOpen(false)
  }

  // Foco inicial (y restauración al elemento que abrió el panel)
  useEffect(() => {
    restoreRef.current = document.activeElement as HTMLElement | null
    panelRef.current?.focus()
    return () => restoreRef.current?.focus?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      // Esc sobre la confirmación = seguir editando (cierra el aviso)
      if (confirmClose) {
        setConfirmClose(false)
        panelRef.current?.focus()
        return
      }
      attemptClose()
      return
    }
    if (e.key !== 'Tab') return
    // Trampa de foco: Tab/Shift+Tab ciclan DENTRO del panel
    const root = panelRef.current
    if (!root) return
    const focusables = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)]
    if (focusables.length === 0) {
      e.preventDefault()
      root.focus()
      return
    }
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || !root.contains(active)) {
      e.preventDefault()
      first.focus()
      return
    }
    if (e.shiftKey && active === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    // z-40: por debajo de CommandPalette (50), TermsDialog (100) y
    // UpdateOverlay (200) — los tres deben poder abrirse POR ENCIMA
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-aether-overlay backdrop-blur-sm"
      onMouseDown={attemptClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t('settings.title')}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
        className="flex h-[85vh] w-[92vw] max-w-5xl flex-col overflow-hidden rounded-xl border border-aether-border bg-aether-surface/85 shadow-2xl outline-none backdrop-blur-2xl"
      >
        <div className="flex items-center justify-between border-b border-aether-border px-6 py-4">
          <div>
            <h1 className="text-base font-semibold text-aether-text">{t('settings.title')}</h1>
            <p className="mt-1 text-[13px] text-aether-text-dim">{t('settings.subtitle')}</p>
          </div>
          <button
            onClick={attemptClose}
            title={t('settings.close')}
            className="rounded px-2 py-1 text-[14px] text-aether-text-dim transition-colors hover:bg-aether-hover-strong hover:text-aether-text"
          >
            ✕
          </button>
        </div>

        {confirmClose && (
          <div className="border-b border-amber-500/30 bg-amber-500/10 px-6 py-3">
            <p className="text-[13px] text-aether-warning">{t('settings.closeConfirmBody')}</p>
            <div className="mt-2 flex gap-2">
              <button
                onClick={() => setSettingsOpen(false)}
                className="rounded border border-amber-500/50 px-3 py-1.5 text-[12px] font-medium text-aether-warning hover:bg-amber-500/20"
              >
                {t('settings.closeDiscard')}
              </button>
              <button
                onClick={() => {
                  setConfirmClose(false)
                  panelRef.current?.focus()
                }}
                className="rounded border border-aether-border px-3 py-1.5 text-[12px] text-aether-text-dim hover:bg-aether-hover"
              >
                {t('settings.closeKeep')}
              </button>
            </div>
          </div>
        )}

        <div className="flex min-h-0 flex-1">
          <div className="w-56 shrink-0 border-r border-aether-border p-2">
            <button
              onClick={() => setSection('general')}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] ${
                section === 'general'
                  ? 'bg-aether-accent/20 text-aether-text-strong'
                  : 'text-aether-text hover:bg-aether-hover'
              }`}
            >
              ⚙️ {t('settings.general')}
            </button>
            <button
              onClick={() => setSection('appearance')}
              className={`mt-0.5 flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] ${
                section === 'appearance'
                  ? 'bg-aether-accent/20 text-aether-text-strong'
                  : 'text-aether-text hover:bg-aether-hover'
              }`}
            >
              🎨 {t('settings.appearance')}
            </button>
            <button
              onClick={() => setSection('providers')}
              className={`mt-0.5 flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] ${
                section === 'providers'
                  ? 'bg-aether-accent/20 text-aether-text-strong'
                  : 'text-aether-text hover:bg-aether-hover'
              }`}
            >
              🔌 {t('settings.providers')}
            </button>
            <button
              onClick={() => setSection('permissions')}
              className={`mt-0.5 flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] ${
                section === 'permissions'
                  ? 'bg-aether-accent/20 text-aether-text-strong'
                  : 'text-aether-text hover:bg-aether-hover'
              }`}
            >
              🔐 {t('perm.title')}
            </button>
            <button
              onClick={() => setSection('packages')}
              className={`mt-0.5 flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] ${
                section === 'packages'
                  ? 'bg-aether-accent/20 text-aether-text-strong'
                  : 'text-aether-text hover:bg-aether-hover'
              }`}
            >
              📦 {t('settings.packages')}
            </button>
            <button
              onClick={() => setSection('feedback')}
              className={`mt-0.5 flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] ${
                section === 'feedback'
                  ? 'bg-aether-accent/20 text-aether-text-strong'
                  : 'text-aether-text hover:bg-aether-hover'
              }`}
            >
              📝 {t('settings.feedbackTitle')}
            </button>
            <button
              onClick={() => setSection('about')}
              className={`mt-0.5 flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] ${
                section === 'about'
                  ? 'bg-aether-accent/20 text-aether-text-strong'
                  : 'text-aether-text hover:bg-aether-hover'
              }`}
            >
              ℹ️ {t('settings.about')}
            </button>
          </div>
          {section === 'general' ? (
            <GeneralSection />
          ) : section === 'appearance' ? (
            <AppearanceSection />
          ) : section === 'permissions' ? (
            <PermissionsSection />
          ) : section === 'packages' ? (
            <PackagesSection />
          ) : section === 'feedback' ? (
            <FeedbackSection />
          ) : section === 'about' ? (
            <AboutSection />
          ) : (
            <ProvidersSection />
          )}
        </div>
      </div>
    </div>
  )
}

function GeneralSection() {
  const language = useSettingsStore((s) => s.language)
  const setLanguage = useSettingsStore((s) => s.setLanguage)
  const autoSave = useUiStore((s) => s.autoSave)
  const toggleAutoSave = useUiStore((s) => s.toggleAutoSave)
  const setTermsDialogOpen = useUiStore((s) => s.setTermsDialogOpen)
  const t = useT()

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <section>
        <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
          {t('settings.language')}
        </label>
        <div className="mt-2">
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as 'es' | 'en')}
            className="w-80 rounded border border-aether-border bg-aether-bg px-3 py-1.5 text-[13px] text-aether-text outline-none focus:border-aether-accent"
          >
            <option value="es">{t('settings.languageEs')}</option>
            <option value="en">{t('settings.languageEn')}</option>
            <option value="pt-BR">{t('settings.languagePt')}</option>
          </select>
        </div>
      </section>
      <section className="mt-6">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
          {t('menu.autoSave')}
        </label>
        <div className="mt-2">
          <button
            onClick={() => toggleAutoSave()}
            className={`rounded border px-3 py-1.5 text-[12px] font-medium ${
              autoSave
                ? 'border-emerald-500/40 bg-emerald-500/10 text-aether-success'
                : 'border-aether-border text-aether-text-dim hover:bg-aether-hover'
            }`}
          >
            {autoSave ? '✓ ON' : 'OFF'}
          </button>
        </div>
      </section>
      <section className="mt-6">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
          {t('terms.dialogTitle')}
        </label>
        <div className="mt-2">
          <button
            onClick={() => setTermsDialogOpen(true)}
            className="rounded border border-aether-border px-3 py-1.5 text-[12px] text-aether-text-dim hover:bg-aether-hover"
          >
            📄 {t('terms.dialogTitle')}
          </button>
        </div>
      </section>
    </div>
  )
}

/**
 * Apariencia (v0.7.1): tema claro/oscuro + preferencias reales de Monaco.
 * Cada control aplica EN VIVO vía uiStore.setEditorPrefs (persistencia
 * inmediata en session.json + bootstrap localStorage) — no hay botón Guardar.
 */
function AppearanceSection() {
  const prefs = useUiStore((s) => s.editorPrefs)
  const setPrefs = useUiStore((s) => s.setEditorPrefs)
  const t = useT()

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <section>
        <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
          {t('settings.theme')}
        </label>
        <div className="mt-2">
          <select
            value={prefs.theme}
            onChange={(e) => setPrefs({ theme: e.target.value as 'dark' | 'light' })}
            className="w-80 rounded border border-aether-border bg-aether-bg px-3 py-1.5 text-[13px] text-aether-text outline-none focus:border-aether-accent"
          >
            <option value="dark">{t('settings.themeDark')}</option>
            <option value="light">{t('settings.themeLight')}</option>
          </select>
        </div>
      </section>
      <section className="mt-6">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
          {t('settings.fontSize')}
        </label>
        <div className="mt-2">
          <select
            value={prefs.fontSize}
            onChange={(e) => setPrefs({ fontSize: Number(e.target.value) })}
            className="w-80 rounded border border-aether-border bg-aether-bg px-3 py-1.5 text-[13px] text-aether-text outline-none focus:border-aether-accent"
          >
            {Array.from({ length: FONT_SIZE_MAX - FONT_SIZE_MIN + 1 }, (_, i) => FONT_SIZE_MIN + i).map(
              (size) => (
                <option key={size} value={size}>
                  {size} px
                </option>
              ),
            )}
          </select>
        </div>
      </section>
      <section className="mt-6">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
          {t('settings.wordWrap')}
        </label>
        <div className="mt-2">
          <button
            onClick={() => setPrefs({ wordWrap: !prefs.wordWrap })}
            className={`rounded border px-3 py-1.5 text-[12px] font-medium ${
              prefs.wordWrap
                ? 'border-aether-accent/40 bg-aether-accent/10 text-aether-text'
                : 'border-aether-border text-aether-text-dim hover:bg-aether-hover'
            }`}
          >
            {prefs.wordWrap ? '✓ ON' : 'OFF'}
          </button>
        </div>
      </section>
      <section className="mt-6">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
          {t('settings.minimap')}
        </label>
        <div className="mt-2">
          <button
            onClick={() => setPrefs({ minimap: !prefs.minimap })}
            className={`rounded border px-3 py-1.5 text-[12px] font-medium ${
              prefs.minimap
                ? 'border-aether-accent/40 bg-aether-accent/10 text-aether-text'
                : 'border-aether-border text-aether-text-dim hover:bg-aether-hover'
            }`}
          >
            {prefs.minimap ? '✓ ON' : 'OFF'}
          </button>
        </div>
      </section>
      <section className="mt-6">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
          {t('settings.tabSize')}
        </label>
        <div className="mt-2">
          <select
            value={prefs.tabSize}
            onChange={(e) => setPrefs({ tabSize: Number(e.target.value) })}
            className="w-80 rounded border border-aether-border bg-aether-bg px-3 py-1.5 text-[13px] text-aether-text outline-none focus:border-aether-accent"
          >
            <option value="2">2</option>
            <option value="4">4</option>
            <option value="8">8</option>
          </select>
        </div>
      </section>
      <p className="mt-6 max-w-xl text-[11px] leading-relaxed text-aether-text-dim">
        {t('settings.appearanceNote')}
      </p>
    </div>
  )
}

function ProvidersSection() {
  const providers = useSettingsStore((s) => s.providers)
  const selectedProviderId = useSettingsStore((s) => s.selectedProviderId)
  const keyConfigured = useSettingsStore((s) => s.keyConfigured)
  const selectProvider = useSettingsStore((s) => s.selectProvider)
  const t = useT()

  const selected = providers.find((p) => p.id === selectedProviderId) ?? null

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-aether-border px-3 py-2">
        {providers.map((provider) => {
          const badge = provider.requiresKey
            ? keyConfigured[provider.id]
              ? '✓'
              : '·'
            : 'local'
          return (
            <button
              key={provider.id}
              onClick={() => selectProvider(provider.id)}
              className={`rounded px-2 py-1 text-[12px] ${
                provider.id === selectedProviderId
                  ? 'bg-aether-accent/20 font-medium text-aether-text-strong'
                  : 'text-aether-text-dim hover:bg-aether-hover'
              }`}
            >
              {provider.name} {badge}
            </button>
          )
        })}
      </div>
      {selected ? (
        <ProviderDetail key={selected.id} provider={selected} />
      ) : (
        <div className="flex flex-1 items-center justify-center text-[13px] text-aether-text-dim">
          {t('settings.noProvider')}
        </div>
      )}
    </div>
  )
}

/** Badge de estado de la API key: configurada+hint, comprobando, rechazada
 *  (con Reintentar), no verificable (con motivo breve), no configurada */
function KeyBadge({ providerId, isConfigured }: { providerId: string; isConfigured: boolean }) {
  const t = useT()
  const status = useSettingsStore((s) => s.keyStatuses[providerId])
  const validation = useSettingsStore((s) => s.keyValidation[providerId])
  const checking = useSettingsStore((s) => s.keyChecking[providerId] ?? false)
  const validateKey = useSettingsStore((s) => s.validateKey)

  // Comprobando (validación en vuelo): spinner + texto
  if (checking) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded bg-aether-accent/15 px-2 py-0.5 text-[11px] text-aether-text-dim">
        <span className="inline-block h-2.5 w-2.5 animate-spin rounded-full border border-aether-text-dim border-t-transparent" />
        {t('settings.keyChecking')}
      </span>
    )
  }

  // Validación rechazada: el proveedor devolvió 401/403
  if (validation?.estado === 'rejected') {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="inline-block rounded bg-red-500/15 px-2 py-0.5 text-[11px] text-aether-danger">
          {t('settings.keyRejected')}
        </span>
        <button
          onClick={() => void validateKey(providerId)}
          className="rounded border border-aether-border px-2 py-0.5 text-[11px] text-aether-text-dim hover:bg-aether-hover"
        >
          {t('settings.keyRetry')}
        </button>
      </span>
    )
  }

  // No verificable: sin red, sin /models, timeout… (con explicación breve)
  if (validation?.estado === 'unverifiable' && validation.motivo !== 'noKey') {
    const reason = t(`settings.reason.${validation.motivo}` as TranslationKey)
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="inline-block rounded bg-amber-500/15 px-2 py-0.5 text-[11px] text-aether-warning">
          {t('settings.keyUnverifiable')}
          {validation.httpStatus ? ` (HTTP ${validation.httpStatus})` : ''} — {reason}
        </span>
        <button
          onClick={() => void validateKey(providerId)}
          className="rounded border border-aether-border px-2 py-0.5 text-[11px] text-aether-text-dim hover:bg-aether-hover"
        >
          {t('settings.keyRetry')}
        </button>
      </span>
    )
  }

  // Configurada (+ hint de últimos 4 si Rust lo calculó, y verificada si aplica)
  if (isConfigured) {
    const verified = validation?.estado === 'valid'
    const withHint = status?.hint ? ` · …${status.hint}` : ''
    return (
      <span className="inline-block rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] text-aether-success">
        {verified ? t('settings.keyValidated') : t('settings.keyConfigured')}
        {withHint}
      </span>
    )
  }

  return (
    <span className="inline-block rounded bg-red-500/15 px-2 py-0.5 text-[11px] text-aether-danger">
      {t('settings.keyNotConfigured')}
    </span>
  )
}

/** Borrar key con confirmación inline de dos pasos (vuelve a normal tras ~5 s) */
function DeleteKeyButton({ providerId }: { providerId: string }) {
  const t = useT()
  const deleteKey = useSettingsStore((s) => s.deleteKey)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (!confirming) return
    const timer = window.setTimeout(() => setConfirming(false), 5000)
    return () => window.clearTimeout(timer)
  }, [confirming])

  if (!confirming) {
    return (
      <button
        onClick={() => setConfirming(true)}
        className="rounded border border-aether-border px-3 py-1.5 text-[13px] text-aether-text-dim hover:bg-aether-hover"
      >
        {t('settings.delete')}
      </button>
    )
  }
  return (
    <span className="flex flex-col gap-1">
      <span className="flex items-center gap-1">
        <span className="text-[11px] text-aether-warning">{t('settings.deleteConfirm')}</span>
        <button
          onClick={() => {
            setConfirming(false)
            void deleteKey(providerId)
          }}
          className="rounded bg-red-500/80 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-500"
        >
          {t('settings.deleteYes')}
        </button>
        <button
          onClick={() => setConfirming(false)}
          className="rounded border border-aether-border px-2 py-1 text-[11px] text-aether-text-dim hover:bg-aether-hover"
        >
          {t('settings.deleteNo')}
        </button>
      </span>
      {providerId === 'custom' && (
        <span className="max-w-xs text-[10px] leading-snug text-aether-text-dim">
          {t('settings.customDeleteWarning')}
        </span>
      )}
    </span>
  )
}

function CustomBaseUrlSection({ savedUrl }: { savedUrl: string }) {
  const t = useT()
  const [urlInput, setUrlInput] = useState(savedUrl)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [keyRemoved, setKeyRemoved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const loadProviders = useSettingsStore((s) => s.loadProviders)

  // Host:puerto exacto al que se enviará la key (feedback en vivo)
  let host: string | null = null
  try {
    if (urlInput.trim()) host = new URL(urlInput.trim()).host || null
  } catch {
    host = null
  }

  const save = async () => {
    setSaving(true)
    setError(null)
    setSaved(false)
    setKeyRemoved(false)
    try {
      const keyWasRemoved = await saveCustomBaseUrl(urlInput.trim() || null)
      setSaved(true)
      if (keyWasRemoved) {
        setKeyRemoved(true)
        // Cambio de host: la key se borró — descarta validaciones en vuelo
        // del custom y refresca estados (badge pasa a "sin key")
        useSettingsStore.getState().discardValidation('custom')
        void loadProviders()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mt-6">
      <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
        {t('settings.customUrl')}
      </label>
      <div className="mt-2 flex max-w-xl gap-2">
        <input
          value={urlInput}
          onChange={(e) => {
            setUrlInput(e.target.value)
            setSaved(false)
            setKeyRemoved(false)
          }}
          // Pendiente si difiere de lo YA guardado (tras guardar + refresh
          // de proveedores el input queda igual a savedUrl → no pendiente)
          data-unsaved={urlInput.trim() !== (savedUrl ?? '').trim() ? 'true' : undefined}
          placeholder={t('settings.customUrlHint')}
          className="flex-1 rounded border border-aether-border bg-aether-bg px-3 py-1.5 font-mono text-[13px] text-aether-text outline-none placeholder:text-aether-text-dim focus:border-aether-accent"
        />
        <button
          onClick={() => void save()}
          disabled={saving}
          className="rounded bg-aether-accent px-3 py-1.5 text-[13px] font-medium text-white disabled:opacity-40"
        >
          {t('settings.customSave')}
        </button>
      </div>
      <p className="mt-2 max-w-xl text-[11px] leading-relaxed text-aether-text-dim">
        {t('settings.customKeyWarning')}
      </p>
      {host && (
        <p className="mt-2 max-w-xl text-[12px] text-aether-text">
          {t('settings.customKeyHost')} <span className="font-mono text-aether-warning">{host}</span>
        </p>
      )}
      {saved && !error && (
        <p className="mt-2 text-xs text-aether-success">{t('settings.customUrlSaved')}</p>
      )}
      {keyRemoved && (
        <p className="mt-2 text-xs text-aether-warning">{t('settings.customKeyRemoved')}</p>
      )}
      {error && <p className="mt-2 text-xs text-aether-danger">{error}</p>}
    </section>
  )
}

function ProviderDetail({ provider }: { provider: ProviderInfo }) {
  const modelByProvider = useSettingsStore((s) => s.modelByProvider)
  const keyConfigured = useSettingsStore((s) => s.keyConfigured)
  const fetchedModels = useSettingsStore((s) => s.fetchedModels)
  const fetchingModels = useSettingsStore((s) => s.fetchingModels)
  const fetchModelsError = useSettingsStore((s) => s.fetchModelsError)
  const setModel = useSettingsStore((s) => s.setModel)
  const saveKey = useSettingsStore((s) => s.saveKey)
  const fetchModels = useSettingsStore((s) => s.fetchModels)
  const t = useT()

  const model = modelByProvider[provider.id] ?? ''
  const isConfigured = keyConfigured[provider.id] ?? false

  const models = fetchedModels[provider.id]?.length
    ? fetchedModels[provider.id]
    : provider.defaultModels
  const isFetching = fetchingModels[provider.id] ?? false
  const [apiKeyInput, setApiKeyInput] = useState('')
  // Filtro de texto sobre el catálogo (id y nombre del modelo)
  const [modelFilter, setModelFilter] = useState('')
  const filteredModels = filterModels(models, modelFilter)

  const effectiveModel = model || models[0]?.id || provider.defaultModels[0]?.id
  const modelInfo = models.find((m) => m.id === effectiveModel) ?? models[0]

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div>
        <h2 className="text-sm font-semibold text-aether-text">{provider.name}</h2>
        <p className="mt-1 font-mono text-xs text-aether-text-dim">
          {provider.baseUrl || t('settings.customNoUrl')}
        </p>
      </div>

      {/* Proveedor personalizado: la URL base se guarda y valida en Rust */}
      {provider.id === 'custom' && <CustomBaseUrlSection savedUrl={provider.baseUrl} />}

      <section className="mt-6">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
          {t('settings.activeModel')}
        </label>
        <div className="mt-2 flex flex-col gap-2">
          {/* Filtro del catálogo: útil con catálogos grandes (OpenRouter 300+) */}
          {models.length > 0 && (
            <input
              value={modelFilter}
              onChange={(e) => setModelFilter(e.target.value)}
              placeholder={t('settings.modelFilter')}
              className="w-80 rounded border border-aether-border bg-aether-bg px-3 py-1.5 text-[13px] text-aether-text outline-none placeholder:text-aether-text-dim focus:border-aether-accent"
            />
          )}
          <select
            value={models.some((m) => m.id === effectiveModel) ? effectiveModel : ''}
            onChange={(e) => setModel(provider.id, e.target.value)}
            className="w-80 rounded border border-aether-border bg-aether-bg px-3 py-1.5 text-[13px] text-aether-text outline-none focus:border-aether-accent"
          >
            <option value="" disabled>
              {t('settings.pickModel')}
            </option>
            {filteredModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id}
                {m.name ? ` — ${m.name}` : ''}
              </option>
            ))}
          </select>
          {models.length > 0 && filteredModels.length === 0 && (
            <p className="text-xs text-aether-warning">
              {t('settings.modelFilterEmpty').replace('{query}', modelFilter.trim())}
            </p>
          )}
          {/* Z.ai sin catálogo verificable: el id se escribe a mano */}
          {provider.id === 'zai' && models.length === 0 && (
            <p className="max-w-xl text-[11px] leading-relaxed text-aether-text-dim">
              {t('settings.zaiManualHint')}
            </p>
          )}
          <div className="flex gap-2">
            <input
              value={modelByProvider[provider.id] ?? ''}
              onChange={(e) => setModel(provider.id, e.target.value)}
              placeholder={t('settings.customModel')}
              className="w-80 rounded border border-aether-border bg-aether-bg px-3 py-1.5 text-[13px] text-aether-text outline-none placeholder:text-aether-text-dim focus:border-aether-accent"
            />
            <button
              onClick={() => void fetchModels(provider.id)}
              disabled={provider.requiresKey && !keyConfigured[provider.id]}
              className="rounded border border-aether-border px-3 py-1.5 text-[13px] text-aether-text-dim hover:bg-aether-hover disabled:opacity-40"
            >
              {isFetching ? t('settings.loadingModels') : t('settings.refreshModels')}
            </button>
          </div>
          {fetchModelsError[provider.id] && (
            <p className="text-xs text-aether-danger">{fetchModelsError[provider.id]}</p>
          )}
          {modelInfo && (
            <p className="mt-2 text-[11px] text-aether-text-dim">
              {modelInfo.maxContextTokens && `${formatTokens(modelInfo.maxContextTokens)} tokens`}
              {modelInfo.modalities.length > 0 && (
                <span> | {modelInfo.modalities.map((m) => MODALITY_LABELS[m] ?? m).join(' + ')}</span>
              )}
            </p>
          )}
        </div>
      </section>

      <section className="mt-6">
        <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
          {t('settings.apiKey')}
        </label>
        {provider.requiresKey ? (
          <div className="mt-2">
            {/* Badge con estados: configurada+hint / comprobando / rechazada / no verificable */}
            <KeyBadge providerId={provider.id} isConfigured={isConfigured} />
            <div className="mt-3 flex max-w-xl gap-2">
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                data-unsaved={apiKeyInput.trim() !== '' ? 'true' : undefined}
                placeholder={t('settings.pasteKey')}
                className="flex-1 rounded border border-aether-border bg-aether-bg px-3 py-1.5 font-mono text-[13px] text-aether-text outline-none placeholder:text-aether-text-dim focus:border-aether-accent"
              />
              <button
                disabled={!apiKeyInput.trim()}
                onClick={() => {
                  void saveKey(provider.id, apiKeyInput.trim())
                  setApiKeyInput('')
                }}
                className="rounded bg-aether-accent px-3 py-1.5 text-[13px] font-medium text-white disabled:opacity-40"
              >
                {t('settings.save')}
              </button>
              {isConfigured && <DeleteKeyButton providerId={provider.id} />}
            </div>
            <p className="mt-2 max-w-xl text-[11px] leading-relaxed text-aether-text-dim">
              {t('settings.keychainNote')}
            </p>
          </div>
        ) : (
          <p className="mt-2 text-[13px] text-aether-text-dim">{t('settings.localProvider')}</p>
        )}
      </section>
    </div>
  )
}

function PermissionsSection() {
  const t = useT()
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const current = rootPath
    ? getPermissions(rootPath)
    : { write: 'ask' as const, execute: 'ask' as const, packages: 'ask' as const }
  // Workspace inseguro (raíz de unidad o el HOME del usuario): los permisos
  // automáticos no se pueden conceder — el backend y el parser lo fuerzan
  const home = getHomeDir()
  const unsafe = rootPath !== null && home !== null && isUnsafeWorkspace(rootPath, home)

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <h2 className="text-[14px] font-semibold text-aether-text">{t('perm.title')}</h2>
      <p className="mt-1 text-[12px] text-aether-text-dim">{t('perm.description')}</p>

      {!rootPath && <p className="mt-4 text-[12px] text-aether-warning">{t('perm.noWorkspace')}</p>}

      {unsafe && (
        <p className="mt-4 max-w-xl text-[12px] leading-relaxed text-aether-warning">
          {t('perm.unsafeWorkspace')}
        </p>
      )}

      {rootPath && !unsafe && (
        <div className="mt-4 max-w-xl space-y-6">
          <section>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
              {t('perm.writeLabel')}
            </label>
            <div className="mt-2 space-y-1">
              <button
                onClick={() => setPermissions(rootPath, { write: 'ask' })}
                className={`block w-full max-w-md rounded border px-3 py-2 text-left text-[13px] transition-colors ${
                  current.write === 'ask'
                    ? 'border-aether-accent bg-aether-accent/10 text-aether-text-strong'
                    : 'border-aether-border bg-aether-bg text-aether-text-dim hover:border-aether-border hover:text-aether-text'
                }`}
              >
                {t('perm.writeAsk')}
              </button>
              <button
                onClick={() => setPermissions(rootPath, { write: 'allow' })}
                className={`block w-full max-w-md rounded border px-3 py-2 text-left text-[13px] transition-colors ${
                  current.write === 'allow'
                    ? 'border-aether-accent bg-aether-accent/10 text-aether-text-strong'
                    : 'border-aether-border bg-aether-bg text-aether-text-dim hover:border-aether-border hover:text-aether-text'
                }`}
              >
                {t('perm.writeAllow')}
              </button>
            </div>
          </section>

          <section>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
              {t('perm.executeLabel')}
            </label>
            <div className="mt-2 space-y-1">
              <button
                onClick={() => setPermissions(rootPath, { execute: 'ask' })}
                className={`block w-full max-w-md rounded border px-3 py-2 text-left text-[13px] transition-colors ${
                  current.execute === 'ask'
                    ? 'border-aether-accent bg-aether-accent/10 text-aether-text-strong'
                    : 'border-aether-border bg-aether-bg text-aether-text-dim hover:border-aether-border hover:text-aether-text'
                }`}
              >
                {t('perm.executeAsk')}
              </button>
              <button
                onClick={() => setPermissions(rootPath, { execute: 'safe' })}
                className={`block w-full max-w-md rounded border px-3 py-2 text-left text-[13px] transition-colors ${
                  current.execute === 'safe'
                    ? 'border-aether-accent bg-aether-accent/10 text-aether-text-strong'
                    : 'border-aether-border bg-aether-bg text-aether-text-dim hover:border-aether-border hover:text-aether-text'
                }`}
              >
                {t('perm.executeSafe')}
              </button>
            </div>
            {/* Qué corre automático en 'safe' y qué usa el agente en su lugar */}
            {current.execute === 'safe' && (
              <p className="max-w-md text-[11px] leading-relaxed text-aether-text-dim">
                {t('perm.safeList')}
              </p>
            )}
          </section>

          {/* v0.6.0 (Fase 1): edición por parte de subagentes / agentes de
              paquetes. Por defecto 'ask' — la tarjeta del chat pide
              confirmación. 'allow' auto-aprueba SOLO write_file: el borrado
              (delete_file) SIEMPRE pide confirmación manual. */}
          <section>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-aether-text-dim">
              {t('perm.packagesLabel')}
            </label>
            <div className="mt-2 space-y-1">
              <button
                onClick={() => setPermissions(rootPath, { packages: 'ask' })}
                className={`block w-full max-w-md rounded border px-3 py-2 text-left text-[13px] transition-colors ${
                  current.packages === 'ask'
                    ? 'border-aether-accent bg-aether-accent/10 text-aether-text-strong'
                    : 'border-aether-border bg-aether-bg text-aether-text-dim hover:border-aether-border hover:text-aether-text'
                }`}
              >
                {t('perm.packagesAsk')}
              </button>
              <button
                onClick={() => setPermissions(rootPath, { packages: 'allow' })}
                className={`block w-full max-w-md rounded border px-3 py-2 text-left text-[13px] transition-colors ${
                  current.packages === 'allow'
                    ? 'border-aether-accent bg-aether-accent/10 text-aether-text-strong'
                    : 'border-aether-border bg-aether-bg text-aether-text-dim hover:border-aether-border hover:text-aether-text'
                }`}
              >
                {t('perm.packagesAllow')}
              </button>
            </div>
            {current.packages === 'allow' && (
              <p className="max-w-md text-[11px] leading-relaxed text-aether-text-dim">
                {t('perm.packagesAllowNote')}
              </p>
            )}
          </section>

          <p className="text-[11px] leading-relaxed text-aether-text-dim">{t('perm.note')}</p>
        </div>
      )}
    </div>
  )
}
