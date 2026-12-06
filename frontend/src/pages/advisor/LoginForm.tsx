import { useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Car, ServiceBuilding } from '../customer/Timeline'

export function LoginForm({ onSignIn }: { onSignIn: (email: string, password: string) => Promise<string | null> }) {
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(await onSignIn(email, password))
    setBusy(false)
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-gradient-to-br from-white via-[#f6fcfa] to-[#e8f8f3] text-ink">
      <Waves />

      <div className="relative mx-auto grid min-h-screen max-w-6xl items-center gap-10 px-5 py-10 lg:grid-cols-[1fr_420px] lg:px-10">
        {/* Left: brand, pitch, illustration */}
        <section className="hidden flex-col lg:flex">
          <Logo />
          <h1 className="mt-12 text-5xl font-extrabold leading-[1.05] tracking-tight text-[#0f1f3a]">
            {t('login.headline1')}
            <br />
            <span className="text-brand-600">{t('login.headline2')}</span>
          </h1>
          <p className="mt-5 max-w-md text-lg text-ink-secondary">{t('login.pitch')}</p>

          <ul className="mt-8 flex gap-10">
            <Feature icon={<PinGlyph />} label={t('login.featureTracking')} />
            <Feature icon={<BellGlyph />} label={t('login.featureNotify')} />
            <Feature icon={<ShieldGlyph />} label={t('login.featureTrusted')} />
          </ul>

          <div aria-hidden className="relative mt-10 h-56 max-w-xl">
            <div className="absolute inset-x-0 bottom-0 h-10 rounded-[50%] bg-[#d9f2e7] blur-sm" />
            <ServiceBuilding className="absolute bottom-6 right-0 w-[62%] drop-shadow-md" />
            <div className="absolute bottom-3 left-0 w-[48%] drop-shadow-xl">
              <Car body="#f8fafc" outline="#bbc0cc" />
            </div>
          </div>
        </section>

        {/* Right: sign-in card */}
        <section className="mx-auto w-full max-w-md">
          <div className="mb-8 flex justify-center lg:hidden">
            <Logo />
          </div>
          <div className="rounded-3xl border border-white bg-white/90 p-7 shadow-[0_20px_60px_-15px_rgba(15,31,58,0.18)] backdrop-blur sm:p-9">
            <div className="flex items-center gap-3" aria-hidden>
              <span className="h-px flex-1 bg-gradient-to-r from-transparent to-brand-300" />
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-50 ring-8 ring-brand-50/50">
                <span className="w-10"><Car /></span>
              </span>
              <span className="h-px flex-1 bg-gradient-to-l from-transparent to-brand-300" />
            </div>

            <h2 className="mt-5 text-center text-2xl font-bold text-[#0f1f3a]">{t('login.welcome')}</h2>
            <p className="mt-1 text-center text-sm text-muted">{t('login.subtitle')}</p>

            <form onSubmit={(e) => void submit(e)} className="mt-7 space-y-4">
              <label className="block">
                <span className="sr-only">{t('advisor.email')}</span>
                <span className="relative block">
                  <MailGlyph className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
                  <input
                    type="email"
                    required
                    autoComplete="username"
                    placeholder={t('login.emailPlaceholder')}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="block h-12 w-full rounded-xl border border-line bg-white pl-12 pr-4 text-sm text-ink transition focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15"
                  />
                </span>
              </label>

              <label className="block">
                <span className="sr-only">{t('advisor.password')}</span>
                <span className="relative block">
                  <LockGlyph className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    placeholder={t('advisor.password')}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="block h-12 w-full rounded-xl border border-line bg-white pl-12 pr-12 text-sm text-ink transition focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                    aria-pressed={showPassword}
                    className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:bg-surface-muted hover:text-ink"
                  >
                    <EyeGlyph off={!showPassword} />
                  </button>
                </span>
              </label>

              {error && (
                <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm text-danger-fg">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-500 to-brand-700 text-sm font-semibold text-white shadow-lg shadow-brand-500/25 transition hover:brightness-105 disabled:opacity-60"
              >
                <ArrowGlyph />
                {busy ? t('login.signingIn') : t('advisor.signInButton')}
              </button>
            </form>

            <p className="mt-7 text-center text-xs text-muted">
              {t('login.noAccount')} <span className="font-semibold text-brand-700">{t('login.askManager')}</span>
            </p>
          </div>
          <p className="mt-4 text-center text-xs text-muted">{t('advisor.signIn')}</p>
        </section>
      </div>
    </main>
  )
}

function Logo() {
  return (
    <div className="flex items-center gap-3">
      <span className="w-14"><Car body="#ffffff" outline="#00c3b4" /></span>
      <div>
        <p className="text-2xl font-extrabold leading-none text-[#0f1f3a]">
          Service<span className="text-brand-600">Pulse</span>
        </p>
        <p className="mt-1 text-xs tracking-wide text-muted">Track · Know · Relax</p>
      </div>
    </div>
  )
}

function Feature({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <li className="flex w-24 flex-col items-center gap-2 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100">{icon}</span>
      <span className="text-xs font-medium leading-tight text-ink-secondary">{label}</span>
    </li>
  )
}

/** Soft mint ribbons in the corners. */
function Waves() {
  return (
    <svg aria-hidden viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 h-full w-full">
      <path d="M1440 0v360c-180-40-260-160-330-260C1060 30 1000 0 960 0z" fill="#cdf3ea" opacity="0.7" />
      <path d="M1440 80v220c-140-30-210-120-260-200-20-30-40-60-60-100h320z" fill="#9fe6d6" opacity="0.45" />
      <path d="M0 900V700c160 60 320 40 480 110 80 35 140 70 200 90z" fill="#d9f5ec" opacity="0.8" />
      <path d="M760 900c140-90 300-150 460-170 90-12 160-6 220 4v166z" fill="#c6efe3" opacity="0.6" />
    </svg>
  )
}

function Glyph({ children, className = 'h-5 w-5' }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {children}
    </svg>
  )
}
const PinGlyph = () => (
  <Glyph>
    <path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z" />
    <circle cx="12" cy="10" r="2.5" />
  </Glyph>
)
const BellGlyph = () => (
  <Glyph>
    <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0" />
  </Glyph>
)
const ShieldGlyph = () => (
  <Glyph>
    <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4" />
  </Glyph>
)
const MailGlyph = ({ className }: { className?: string }) => (
  <Glyph className={className}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M3 7l9 6 9-6" />
  </Glyph>
)
const LockGlyph = ({ className }: { className?: string }) => (
  <Glyph className={className}>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Glyph>
)
const ArrowGlyph = () => (
  <Glyph className="h-4 w-4">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Glyph>
)
const EyeGlyph = ({ off }: { off: boolean }) => (
  <Glyph>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
    {off && <path d="M3 3l18 18" />}
  </Glyph>
)
