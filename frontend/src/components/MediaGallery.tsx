import { useEffect, useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { MediaView } from '../api/types'
import { MediaThumb } from './MediaThumb'

/** Small square preview; a video shows its first frame with a play badge (it plays in the popup). */
function MiniThumb({ item }: { item: MediaView }) {
  if (!item.url) return <span className="block h-14 w-14 animate-pulse rounded-lg bg-surface-muted" />
  return (
    <span className="relative block h-14 w-14 overflow-hidden rounded-lg bg-black">
      {item.kind === 'video' ? (
        <>
          <video src={`${item.url}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
          <span aria-hidden className="absolute inset-0 flex items-center justify-center text-lg text-white drop-shadow">▶</span>
        </>
      ) : (
        <img src={item.url} alt="" loading="lazy" className="h-full w-full object-cover" />
      )}
    </span>
  )
}

interface MediaGalleryProps {
  items: MediaView[]
  title: string
  /** Thumbnails shown before the "View all" button. */
  preview?: number
  /** Caption, status and actions under each item in the popup. */
  details?: (item: MediaView) => ReactNode
}

/** A compact strip of thumbnails plus a "View all" button; the full photos and videos open in a popup. */
export function MediaGallery({ items, title, preview = 3, details }: MediaGalleryProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open])

  if (items.length === 0) return null
  const shown = items.slice(0, preview)
  const more = items.length - shown.length

  return (
    <>
      <div className="flex items-center gap-2">
        {shown.map((m) => (
          <button key={m.id} type="button" onClick={() => setOpen(true)} aria-label={m.caption ?? t('gallery.open')} className="rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
            <MiniThumb item={m} />
          </button>
        ))}
        {more > 0 && (
          <button type="button" onClick={() => setOpen(true)} className="flex h-14 w-14 items-center justify-center rounded-lg bg-surface-muted text-sm font-semibold text-ink-secondary">
            +{more}
          </button>
        )}
        <button type="button" onClick={() => setOpen(true)} className="ml-auto text-sm font-semibold text-brand-700 hover:underline">
          {t('gallery.viewAll', { count: items.length })}
        </button>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setOpen(false)}>
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-surface-raised shadow-2xl"
          >
            <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 id={titleId} className="text-base font-semibold text-ink">
                {title} <span className="text-sm font-normal text-muted">({items.length})</span>
              </h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t('gallery.close')}
                className="flex h-8 w-8 items-center justify-center rounded-full text-ink-secondary hover:bg-surface-muted"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </header>
            <ul className="grid grid-cols-1 gap-4 overflow-y-auto p-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((m) => (
                <li key={m.id} className="space-y-1">
                  <MediaThumb item={m} alt={m.caption ?? ''} openLabel={t('gallery.open')} />
                  {details?.(m)}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </>
  )
}
