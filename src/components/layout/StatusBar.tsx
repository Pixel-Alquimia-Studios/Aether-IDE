import { formatDisplayPath } from '@/lib/workspace/format'
import { useT } from '@/lib/i18n'
import { useEditorStore } from '@/stores/editorStore'
import { useAgentStore } from '@/stores/agentStore'
import { useGitStore } from '@/stores/gitStore'

export function StatusBar() {
  const activeTabId = useEditorStore((s) => s.activeTabId)
  const sessionUsage = useAgentStore((s) => s.sessionUsage)
  const activeTab = useEditorStore((s) => s.tabs.find((t) => t.id === s.activeTabId))
  const dirty = useGitStore((s) => s.status.length)
  const t = useT()

  return (
    <div className="flex h-6 items-center justify-between border-t border-aether-border bg-aether-surface px-3 text-[11px] text-aether-text-dim">
      <div className="flex min-w-0 items-center gap-3">
        {dirty > 0 && (
          <span title="Cambios sin confirmar" className="flex shrink-0 items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            {dirty} cambio{dirty !== 1 ? 's' : ''}
          </span>
        )}
        <span className="truncate">
          {activeTabId ? formatDisplayPath(activeTabId) : t('status.noFile')}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <span className="text-aether-accent/70">✦ Aether</span>
        {activeTab && <span className="uppercase">{activeTab.language}</span>}
        {/* Fase 4 (v0.7.0): contador de tokens de sesi�n */}
        <span className="text-[10px] text-aether-text-dim flex items-center gap-1">
          ? {sessionUsage.outputTokens} tok
        </span>
        {activeTab && <span className="uppercase">{activeTab.language}</span>}
      </div>
    </div>
  )
}
