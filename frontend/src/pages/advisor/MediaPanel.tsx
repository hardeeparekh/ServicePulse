import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { advisorApi } from '../../api/endpoints'
import type { AdvisorRoView } from '../../api/types'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { MediaThumb } from '../../components/MediaThumb'
import { ErrorMessage } from '../../components/QueryState'
import { useAdvisorRefresh } from './useAdvisorRefresh'

const CUSTOMER_VISIBLE = ['sent', 'approved', 'deferred', 'declined', 'completed']

/** Shop-floor photos and videos: the advisor reviews each one and shares it with the customer. */
export function MediaPanel({ ro }: { ro: AdvisorRoView }) {
  const { t } = useTranslation()
  const refresh = useAdvisorRefresh(ro.ro_id)
  const items = ro.media ?? []
  const lineById = new Map(ro.all_lines.map((l) => [l.id, l]))
  const share = useMutation({ mutationFn: (id: string) => advisorApi.shareMedia(ro.ro_id, id), onSuccess: refresh })
  const remove = useMutation({ mutationFn: (id: string) => advisorApi.deleteMedia(ro.ro_id, id), onSuccess: refresh })
  const pending = items.filter((m) => !m.shared).length

  return (
    <Card
      title={t('advisor.media')}
      actions={pending > 0 ? <span className="rounded-full bg-warn-bg px-2 py-0.5 text-xs font-semibold text-warn-fg">{t('advisor.mediaPending')}: {pending}</span> : undefined}
    >
      <p className="text-xs text-muted">{t('advisor.mediaHint')}</p>
      {share.error && <ErrorMessage error={share.error} />}
      {remove.error && <ErrorMessage error={remove.error} />}
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{t('advisor.noMedia')}</p>
      ) : (
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {items.map((m) => {
            const line = m.estimate_line_id ? lineById.get(m.estimate_line_id) : undefined
            const waitingForLine = m.shared && line !== undefined && !CUSTOMER_VISIBLE.includes(line.status)
            return (
              <li key={m.id} className="space-y-1">
                <MediaThumb item={m} alt={m.caption ?? ''} />
                {m.caption && <p className="text-xs font-medium text-ink">{m.caption}</p>}
                {line && <p className="text-xs text-muted">{line.description}</p>}
                <p className={`text-xs font-semibold ${m.shared ? 'text-ok-fg' : 'text-warn-fg'}`}>
                  {m.shared ? t('advisor.mediaShared') : t('advisor.mediaPending')}
                </p>
                {waitingForLine && <p className="text-xs text-muted">{t('advisor.mediaHidden')}</p>}
                <div className="flex flex-wrap gap-1">
                  {!m.shared && (
                    <Button size="sm" disabled={share.isPending} onClick={() => share.mutate(m.id)}>{t('advisor.mediaShare')}</Button>
                  )}
                  <Button variant="ghost" size="sm" disabled={remove.isPending} onClick={() => remove.mutate(m.id)}>{t('advisor.mediaDelete')}</Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}
