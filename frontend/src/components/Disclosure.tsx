import type { ReactNode } from 'react'

export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="rounded-xl border border-line bg-surface-raised p-4 shadow-card">
      <summary className="cursor-pointer text-base font-semibold text-ink">{title}</summary>
      <div className="mt-3">{children}</div>
    </details>
  )
}
