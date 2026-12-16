import type { MediaView } from '../api/types'

/** One photo or video. Videos play inline (playsInline keeps iPhone from forcing fullscreen). */
export function MediaThumb({ item, alt, openLabel }: { item: MediaView; alt: string; openLabel?: string }) {
  if (!item.url) return <div className="aspect-square w-full animate-pulse rounded-lg bg-surface-muted" />
  if (item.kind === 'video') {
    return (
      <video controls playsInline preload="metadata" className="aspect-square w-full rounded-lg bg-black object-contain">
        <source src={item.url} type={item.content_type} />
      </video>
    )
  }
  return (
    <a href={item.url} target="_blank" rel="noreferrer" aria-label={openLabel}>
      <img src={item.url} alt={alt} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />
    </a>
  )
}
