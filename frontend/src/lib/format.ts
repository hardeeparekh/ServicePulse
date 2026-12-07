export function formatCents(cents: number, locale = 'en-US'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' }).format(cents / 100)
}

export function formatInrPaise(paise: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100)
}

function timeParts(iso: string, locale: string): { clock: string; period: string } {
  const parts = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(iso))
  const period = parts.find((p) => p.type === 'dayPeriod')?.value ?? ''
  const clock = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim()
  return { clock, period }
}

/** '2:15 PM' */
export function formatTime(iso: string, locale = 'en-US'): string {
  const { clock, period } = timeParts(iso, locale)
  return `${clock} ${period}`.trim()
}

/** '2:15 to 3:00 PM'. The first period is dropped when both ends share it. */
export function formatWindow(startIso: string, endIso: string, toWord: string, locale = 'en-US'): string {
  const start = timeParts(startIso, locale)
  const end = timeParts(endIso, locale)
  const first = start.period === end.period ? start.clock : `${start.clock} ${start.period}`.trim()
  return `${first} ${toWord} ${end.clock} ${end.period}`.trim()
}

export function formatDate(iso: string, locale = 'en-US'): string {
  return new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${iso.slice(0, 10)}T12:00:00`))
}

export function minutesSince(iso: string, now = Date.now()): number {
  return Math.max(0, Math.round((now - Date.parse(iso)) / 60_000))
}

/** 'in 12 minutes' or '12 minutes ago' for a signed minute offset (negative is the past). */
export function formatRelativeMinutes(minutes: number, locale = 'en-US'): string {
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (Math.abs(minutes) >= 120) return rtf.format(Math.round(minutes / 60), 'hour')
  return rtf.format(minutes, 'minute')
}

export function formatDateTime(iso: string, locale = 'en-US'): string {
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
}

/** Combines today's date with an 'HH:MM' value from a time input into an ISO string. */
export function todayAt(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date()
  d.setHours(h, m, 0, 0)
  return d.toISOString()
}

/** Converts an ISO time to the value format of an <input type="time">. */
export function toTimeInput(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const UNIT_LABELS: Record<string, string> = { mm: 'mm', '32nds_in': '/32 in', percent_of_rated: '% of rated', percent: '%', ph: 'pH' }
export const unitLabel = (unit: string | null): string => (unit ? (UNIT_LABELS[unit] ?? unit) : '')
