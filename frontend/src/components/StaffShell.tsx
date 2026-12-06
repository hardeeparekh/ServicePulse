import type { ReactNode } from 'react'
import { Car } from '../pages/customer/Timeline'

interface StaffShellProps {
  /** Screen name shown after the product name, e.g. "Advisor". */
  title: string
  right?: ReactNode
  banner?: ReactNode
  children: ReactNode
  /** "dark" is the ops look (simulator); "light" matches the customer tracker (advisor). */
  theme?: 'dark' | 'light'
}

/**
 * Chrome for staff screens. Dark sets data-theme so every semantic token below it
 * switches to Tekion's dark gray ramp; light keeps the customer page's white and mint.
 */
export function StaffShell({ title, right, banner, children, theme = 'dark' }: StaffShellProps) {
  if (theme === 'light') {
    return (
      <div data-theme="staff-light" className="min-h-screen bg-gradient-to-b from-[#eef9f5] to-[#f7fbfa] text-ink">
        {banner}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line/70 bg-white/85 px-6 py-3 backdrop-blur">
          <h1 className="flex items-center gap-3">
            <span className="w-10"><Car /></span>
            <span className="text-lg font-extrabold text-[#0f1f3a]">
              Service<span className="text-brand-600">Pulse</span>
            </span>
            <span aria-hidden className="h-5 w-px bg-line" />
            <span className="text-sm font-medium text-muted">{title}</span>
          </h1>
          {right}
        </header>
        {children}
      </div>
    )
  }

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
