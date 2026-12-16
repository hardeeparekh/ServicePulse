import { useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { simApi } from '../../api/endpoints'
import type { SimRoSummary } from '../../api/types'
import { Button } from '../../components/Button'
import { MediaGallery } from '../../components/MediaGallery'
import { ErrorMessage } from '../../components/QueryState'
import { queryKeys } from '../../lib/queryKeys'
import { Panel } from '../customer/Timeline'

/** Shop floor: upload photos or videos of old parts, new parts or damage. The advisor shares them with the customer. */
export function MediaUploadPanel({ ro }: { ro: SimRoSummary }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [caption, setCaption] = useState('')
  const [lineId, setLineId] = useState('')
  const key = queryKeys.simMedia(ro.ro_id)
  const data = useQuery({ queryKey: key, queryFn: () => simApi.media(ro.ro_id), refetchInterval: 5000 })
  const refresh = () => client.invalidateQueries({ queryKey: key })

  const upload = useMutation({
    mutationFn: () => simApi.uploadMedia(ro.ro_id, file as File, caption.trim(), lineId),
    onSuccess: async () => {
      setFile(null)
      setCaption('')
      if (fileInput.current) fileInput.current.value = ''
      await refresh()
    },
  })
  const remove = useMutation({ mutationFn: (id: string) => simApi.deleteMedia(ro.ro_id, id), onSuccess: refresh })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (file) upload.mutate()
  }

  const items = data.data?.media ?? []
  const lines = data.data?.lines ?? []
  const lineById = new Map(lines.map((l) => [l.id, l]))
  const input = 'mt-1 block h-9 w-full rounded-lg border border-line-strong px-2 text-sm'

  return (
    <Panel title={t('sim.media.title')}>
      <p className="text-xs text-muted">{t('sim.media.hint')}</p>
      <form onSubmit={submit} className="mt-3 space-y-2">
        <label className="block text-xs text-muted">
          {t('sim.media.file')}
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
            required
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="mt-1 block w-full text-sm text-ink"
          />
        </label>
        <label className="block text-xs text-muted">
          {t('sim.media.caption')}
          <input value={caption} maxLength={200} placeholder={t('sim.media.captionPlaceholder')} onChange={(e) => setCaption(e.target.value)} className={input} />
        </label>
        <label className="block text-xs text-muted">
          {t('sim.media.line')}
          <select value={lineId} onChange={(e) => setLineId(e.target.value)} className={input}>
            <option value="">{t('sim.media.noLine')}</option>
            {lines.map((l) => (
              <option key={l.id} value={l.id}>{l.description}</option>
            ))}
          </select>
        </label>
        <Button type="submit" block disabled={!file || upload.isPending}>
          {upload.isPending ? t('sim.media.uploading') : t('sim.media.upload')}
        </Button>
      </form>
      {upload.error && <ErrorMessage error={upload.error} />}
      {remove.error && <ErrorMessage error={remove.error} />}

      <div className="mt-3">
        {items.length === 0 ? (
          <p className="text-sm text-muted">{t('sim.media.empty')}</p>
        ) : (
          <MediaGallery
            items={items}
            title={t('sim.media.title')}
            details={(m) => {
              const line = m.estimate_line_id ? lineById.get(m.estimate_line_id) : undefined
              return (
                <>
                  {m.caption && <p className="text-sm font-medium text-ink">{m.caption}</p>}
                  {line && <p className="text-xs text-muted">{line.description}</p>}
                  <p className={`text-xs font-semibold ${m.shared ? 'text-ok-fg' : 'text-warn-fg'}`}>
                    {m.shared ? t('sim.media.shared') : t('sim.media.pending')}
                  </p>
                  {m.shared && (
                    <p className={`text-xs font-semibold ${m.customer_decision === 'approved' ? 'text-ok-fg' : m.customer_decision === 'declined' ? 'text-danger-fg' : 'text-muted'}`}>
                      {m.customer_decision === 'approved' ? t('sim.media.customerApproved') : m.customer_decision === 'declined' ? t('sim.media.customerDeclined') : t('sim.media.customerWaiting')}
                      {m.customer_note ? `: ${m.customer_note}` : ''}
                    </p>
                  )}
                  {!m.shared && (
                    <Button variant="ghost" size="sm" disabled={remove.isPending} onClick={() => remove.mutate(m.id)}>{t('sim.media.delete')}</Button>
                  )}
                </>
              )
            }}
          />
        )}
      </div>
    </Panel>
  )
}
