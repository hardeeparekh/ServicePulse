import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Car, ServiceBuilding } from './customer/Timeline'

const YEAR = new Date().getFullYear()

export default function HomePage() {
  const { t } = useTranslation()

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-gradient-to-b from-white via-[#f6fcfa] to-[#e9f8f3] text-ink">
      <Waves />

      {/* header */}
      <header className="relative border-b border-line/60 bg-white/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-5 py-4">
          <Link to="/" className="flex items-center gap-3">
            <span className="w-11"><Car body="#ffffff" outline="#00c3b4" /></span>
            <span className="text-xl font-extrabold text-[#0f1f3a]">
              Service<span className="text-brand-600">Pulse</span>
            </span>
          </Link>
          <span aria-hidden className="hidden h-6 w-px bg-line sm:block" />
          <span className="hidden text-sm text-muted sm:block">Track · Know · Relax</span>
        </div>
      </header>

      <main className="relative mx-auto w-full max-w-6xl flex-1 px-5 pb-10 pt-12 sm:pt-16">
        {/* hero */}
        <section className="relative text-center">
          <div aria-hidden className="pointer-events-none absolute -left-6 top-6 hidden w-64 opacity-90 lg:block xl:-left-16">
            <ServiceBuilding className="w-full drop-shadow-md" />
          </div>
          <div aria-hidden className="pointer-events-none absolute -right-4 top-16 hidden w-56 lg:block xl:-right-12">
            <Car body="#f8fafc" outline="#bbc0cc" className="drop-shadow-xl" />
          </div>

          <span className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-4 py-1.5 text-sm font-medium text-brand-700 ring-1 ring-brand-100">
            <span aria-hidden className="h-2 w-2 rounded-full bg-brand-500" />
            {t('home.welcome')} 👋
          </span>
          <h1 className="mx-auto mt-5 flex max-w-3xl items-center justify-center gap-4 text-4xl font-extrabold tracking-tight text-[#0f1f3a] sm:text-5xl">
            <span aria-hidden className="hidden h-px w-12 bg-gradient-to-r from-transparent to-brand-400 md:block" />
            <span>
              {t('login.headline1')} <span className="text-brand-600">{t('login.headline2')}</span>
            </span>
            <span aria-hidden className="hidden h-px w-12 bg-gradient-to-l from-transparent to-brand-400 md:block" />
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-lg text-ink-secondary">{t('home.subtitle')}</p>
        </section>

        {/* entry cards */}
        <nav aria-label={t('home.choose')} className="mx-auto mt-12 grid max-w-3xl gap-5 sm:grid-cols-2">
          <EntryCard
            to="/advisor"
            primary
            icon={<ConsoleGlyph />}
            title={t('app.advisor')}
            body={t('home.advisorBody')}
            cta={t('home.advisorCta')}
          />
          <EntryCard
            to="/sim"
            icon={<HeadsetGlyph />}
            title={t('app.sim')}
            body={t('home.simBody')}
            cta={t('home.simCta')}
          />
        </nav>

        {/* features */}
        <ul className="mx-auto mt-14 grid max-w-5xl grid-cols-2 gap-y-6 rounded-2xl border border-white bg-white/70 px-4 py-5 shadow-card backdrop-blur md:grid-cols-4 md:divide-x md:divide-line">
          <Feature icon={<BoltGlyph />} title={t('home.f1Title')} body={t('home.f1Body')} />
          <Feature icon={<ShieldGlyph />} title={t('home.f2Title')} body={t('home.f2Body')} />
          <Feature icon={<ClockGlyph />} title={t('home.f3Title')} body={t('home.f3Body')} />
          <Feature icon={<HeartGlyph />} title={t('home.f4Title')} body={t('home.f4Body')} />
        </ul>
      </main>

      <footer className="relative py-6 text-center text-xs text-muted">
        <span className="inline-flex items-center gap-3">
          <span aria-hidden className="h-px w-16 bg-line" />
          ServicePulse © {YEAR} · {t('home.footer')}
          <span aria-hidden className="h-px w-16 bg-line" />
        </span>
      </footer>
    </div>
  )
}

function EntryCard({ to, icon, title, body, cta, primary = false }: {
  to: string; icon: ReactNode; title: string; body: string; cta: string; primary?: boolean
}) {
  return (
    <Link
      to={to}
      className={`group relative flex flex-col items-center overflow-hidden rounded-2xl border bg-white p-7 text-center shadow-card transition hover:-translate-y-0.5 hover:shadow-lg ${
        primary ? 'border-brand-300 ring-4 ring-brand-500/10' : 'border-line/70 hover:border-brand-300'
      }`}
    >
      <span aria-hidden className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-brand-50" />
      <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-brand-50 text-brand-700 ring-8 ring-brand-50/60">
        {icon}
      </span>
      <h2 className="relative mt-5 text-xl font-bold text-[#0f1f3a]">{title}</h2>
      <p className="relative mt-2 text-sm text-ink-secondary">{body}</p>
      <span
        className={`relative mt-6 inline-flex h-11 w-full max-w-60 items-center justify-center gap-2 rounded-full text-sm font-semibold transition ${
          primary
            ? 'bg-gradient-to-r from-brand-600 to-brand-700 text-white shadow-md shadow-brand-500/25 group-hover:brightness-105'
            : 'border border-brand-600 text-brand-700 group-hover:bg-brand-50'
        }`}
      >
        {cta}
        <svg viewBox="0 0 24 24" className="h-4 w-4 transition group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </span>
    </Link>
  )
}

function Feature({ icon, title, body }: { icon: ReactNode; title: string; body: string }) {
  return (
    <li className="flex items-center justify-center gap-3 px-3">
      <span className="shrink-0 text-brand-600">{icon}</span>
      <span className="text-left">
        <span className="block text-sm font-semibold text-[#0f1f3a]">{title}</span>
        <span className="block text-xs text-muted">{body}</span>
      </span>
    </li>
  )
}

function Waves() {
  return (
    <svg aria-hidden viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 h-full w-full">
      <path d="M1440 0v300c-160-30-240-140-300-230C1110 30 1070 0 1040 0z" fill="#d6f5ee" opacity="0.6" />
      <path d="M0 900V760c180 50 360 30 520 90 60 22 110 40 150 50z" fill="#d9f5ec" opacity="0.8" />
      <path d="M820 900c160-80 330-130 480-140 60-4 100 0 140 6v134z" fill="#c6efe3" opacity="0.6" />
    </svg>
  )
}

function Glyph({ children, className = 'h-6 w-6' }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {children}
    </svg>
  )
}
const ConsoleGlyph = () => (
  <Glyph className="h-7 w-7">
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M7 12l3-3 2 2 4-4M8 20h8M12 16v4" />
  </Glyph>
)
const HeadsetGlyph = () => (
  <Glyph className="h-7 w-7">
    <path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14a2 2 0 0 1 2-2h1v6H6a2 2 0 0 1-2-2zM20 14a2 2 0 0 0-2-2h-1v6h1a2 2 0 0 0 2-2zM17 18c0 2-2 3-5 3" />
  </Glyph>
)
const BoltGlyph = () => <Glyph><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></Glyph>
const ShieldGlyph = () => <Glyph><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4" /></Glyph>
const ClockGlyph = () => (
  <Glyph>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Glyph>
)
const HeartGlyph = () => <Glyph><path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" /></Glyph>
