import type { ReactNode } from 'react'

interface StaffShellProps {
  /** Screen name shown after the product name, e.g. "Advisor". */
  title: string
  right?: ReactNode
  banner?: ReactNode
  children: ReactNode
}

/**
 * Dark "ops" chrome for staff screens (advisor, simulator). Sets data-theme so
 * every semantic token below it switches to Tekion's dark gray ramp.
 */
export function StaffShell({ title, right, banner, children }: StaffShellProps) {
  return (
    <div data-theme="dark" className="min-h-screen bg-surface text-ink">
      {banner}
      <header className="flex items-center justify-between border-b border-line bg-surface-raised px-6 py-3">
        <h1 className="flex items-center gap-2 text-lg font-bold">
          <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full bg-brand-500" />
          <span>ServicePulse</span>
          <span className="font-normal text-muted">/ {title}</span>
        </h1>
        {right}
      </header>
      {children}
    </div>
  )
}
