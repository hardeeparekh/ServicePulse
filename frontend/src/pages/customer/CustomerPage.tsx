import { useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { customerApi } from '../../api/endpoints'
import type { CustomerRoView } from '../../api/types'
import { Button } from '../../components/Button'
import { QueryState } from '../../components/QueryState'
import { formatTime } from '../../lib/format'
import { queryKeys } from '../../lib/queryKeys'
import { useRoLive } from '../../lib/realtime'
import { AskChat } from './AskBox'
import { DecisionCard } from './DecisionCard'
import { EtdCard } from './EtdCard'
import { ReadyCard } from './ReadyCard'
import { Receipt } from './Receipt'
import {
  BuildingIcon, CalendarIcon, Car, ChatIcon, ClockIcon, FlagIcon, HashIcon, HelpIcon, HomeIcon, InfoIcon,
  JourneyCard, Panel, PhoneIcon, ServiceBuilding, ServiceTimeline, UserIcon,
} from './Timeline'
import { progressPercent } from '../../lib/stages'
import { WrapupCard } from './WrapupCard'

function Header({ view }: { view: CustomerRoView }) {
  const { t } = useTranslation()
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-200">
          <UserIcon className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-xl font-bold text-ink">{t('track.hello', { name: view.customer.first_name })} 👋</h1>
          <p className="text-sm text-muted">{t('track.subtitle')}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-ok-bg px-3 py-1.5 text-xs font-semibold text-ok-fg">
          <span aria-hidden className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:animate-none" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          {t('track.live')}
        </span>
      </div>
    </header>
  )
}

function ProgressRing({ pct }: { pct: number }) {
  const r = 26
  const c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 64 64" className="h-20 w-20 -rotate-90" aria-hidden>
      <circle cx="32" cy="32" r={r} fill="none" stroke="#eceef3" strokeWidth="6" />
      <circle
        cx="32" cy="32" r={r} fill="none" stroke="#00c3b4" strokeWidth="6" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)}
        className="transition-[stroke-dashoffset] duration-1000"
      />
    </svg>
  )
}

function VehicleSummary({ view }: { view: CustomerRoView }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const { vehicle } = view
  const vehicleName = [vehicle.year, vehicle.make, vehicle.model, vehicle.trim].filter(Boolean).join(' ')
  const checkIn = view.timeline[0]?.reached_at
  const pickupAt = view.etd.window_end ?? view.promise_at
  const pct = progressPercent(view.timeline)

  return (
    <Panel className="grid gap-4 sm:grid-cols-[auto_1fr] lg:grid-cols-[auto_1fr_auto_auto_auto] lg:items-center">
      <div className="flex items-center gap-4 lg:contents">
        <div className="flex h-20 w-32 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-50 to-[#f2fbf7] px-3">
          <Car />
        </div>
        <div className="min-w-0">
          <p className="text-lg font-bold text-ink">{vehicleName}</p>
          <p className="mt-1 inline-flex items-center gap-1.5 rounded-md bg-surface-muted px-2 py-0.5 text-xs font-medium text-ink-secondary">
            <HashIcon /> {view.ro_number}
          </p>
          {view.advisor && <p className="mt-1 text-xs text-muted">{t('header.advisor', { name: view.advisor.display_name })}</p>}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 border-t border-line pt-4 sm:col-span-2 lg:contents">
        <div className="text-center lg:border-l lg:border-line lg:px-6">
          <ClockIcon className="mx-auto h-5 w-5 text-brand-600" />
          <p className="mt-1 text-xs text-muted">{t('track.checkIn')}</p>
          <p className="text-base font-bold text-ink sm:text-lg">{checkIn ? formatTime(checkIn, locale) : '—'}</p>
        </div>
        <div className="text-center lg:border-l lg:border-line lg:px-6">
          <CalendarIcon className="mx-auto h-5 w-5 text-brand-600" />
          <p className="mt-1 text-xs text-muted">{t('track.pickup')}</p>
          <p className="text-base font-bold text-brand-700 sm:text-lg">{formatTime(pickupAt, locale)}</p>
        </div>
        <div className="flex flex-col items-center lg:border-l lg:border-line lg:pl-6">
          <div className="relative">
            <ProgressRing pct={pct} />
            <span className="absolute inset-0 flex items-center justify-center text-base font-bold text-ink">{pct}%</span>
          </div>
          <p className="text-xs text-muted">{t('track.progress')}</p>
        </div>
      </div>
    </Panel>
  )
}

function StatusHero({ view }: { view: CustomerRoView }) {
  const { t } = useTranslation()
  const key =
    view.customer_step === 'done' ? 'done' : view.is_ready ? 'ready' : view.customer_step === 'decision' ? 'decision' : 'servicing'
  return (
    <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-700 to-[#0b4f47] p-5 text-white shadow-card">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
          <FlagIcon className="h-5 w-5" />
        </span>
        <div>
          <h2 className="text-lg font-semibold leading-snug">{t(`track.hero.${key}.title`)}</h2>
          <p className="mt-1 text-sm text-white/80">{t(`track.hero.${key}.body`)}</p>
        </div>
      </div>
      <svg aria-hidden viewBox="0 0 100 40" className="pointer-events-none absolute -bottom-2 -right-4 w-32 opacity-15">
        <circle cx="70" cy="30" r="30" fill="#fff" />
      </svg>
    </section>
  )
}

function QuickInfo({ view }: { view: CustomerRoView }) {
  const { t } = useTranslation()
  const rows: { icon: ReactNode; label: string; value: ReactNode }[] = [
    { icon: <BuildingIcon />, label: t('track.serviceCenter'), value: view.dealership.name },
    ...(view.dealership.phone
      ? [{ icon: <PhoneIcon />, label: t('track.contact'), value: <a className="text-brand-700 hover:underline" href={`tel:${view.dealership.phone}`}>{view.dealership.phone}</a> }]
      : []),
    ...(view.advisor ? [{ icon: <UserIcon />, label: t('track.advisor'), value: view.advisor.display_name }] : []),
    { icon: <HashIcon />, label: t('track.ro'), value: view.ro_number },
    { icon: <HelpIcon />, label: t('track.needHelp'), value: <a className="font-semibold text-brand-700 hover:underline" href="#ask">{t('track.askAdvisor')} ›</a> },
  ]
  return (
    <Panel id="contact" title={t('track.quickInfo')} icon={<InfoIcon />}>
      <dl className="space-y-3 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-3">
            <dt className="flex items-center gap-2 text-muted">
              <span className="text-ink-secondary">{r.icon}</span>
              {r.label}
            </dt>
            <dd className="text-right font-medium text-ink">{r.value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
}

function Sidebar() {
  const { t } = useTranslation()
  const links = [
    { href: '#journey', label: t('track.navTrack'), icon: <HomeIcon />, active: true },
    { href: '#ask', label: t('track.navQuestions'), icon: <ChatIcon /> },
    { href: '#contact', label: t('track.navContact'), icon: <PhoneIcon /> },
  ]
  return (
    <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-line/70 bg-gradient-to-b from-white to-[#eef9f5] px-4 py-6 lg:flex">
      <div className="text-center">
        <div className="mx-auto w-14"><Car /></div>
        <p className="mt-1 text-xl font-bold text-brand-700">ServicePulse</p>
        <p className="text-xs text-muted">{t('track.tagline')}</p>
      </div>
      <nav className="mt-8 space-y-1">
        {links.map((l) => (
          <a
            key={l.href}
            href={l.href}
            aria-current={l.active ? 'page' : undefined}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${
              l.active ? 'bg-brand-600 text-white shadow' : 'text-ink-secondary hover:bg-white'
            }`}
          >
            {l.icon}
            {l.label}
          </a>
        ))}
      </nav>
      <div className="mt-auto">
        <ServiceBuilding className="w-full" />
        <p className="mt-3 text-center font-serif text-sm italic text-ink-secondary">{t('track.motto')}</p>
      </div>
    </aside>
  )
}

function Footer({ token, optedIn }: { token: string; optedIn: boolean }) {
  const { t } = useTranslation()
  const [done, setDone] = useState(!optedIn)
  const optOut = useMutation({ mutationFn: () => customerApi.optOut(token), onSuccess: () => setDone(true) })

  return (
    <footer className="space-y-2 pb-8 pt-2 text-center text-xs text-muted">
      <p>{t('footer.stop')}</p>
      {done ? (
        <p role="status">{t('footer.optedOut')}</p>
      ) : (
        <Button variant="ghost" disabled={optOut.isPending} onClick={() => optOut.mutate()}>
          {t('footer.optOut')}
        </Button>
      )}
      {optOut.isError && <p role="alert" className="text-danger-fg">{t('common.error')}</p>}
    </footer>
  )
}

function CustomerView({ view, token }: { view: CustomerRoView; token: string }) {
  const { t } = useTranslation()
  const undecided = view.lines.filter((l) => l.status === 'sent')
  const decided = view.lines.filter((l) => l.status !== 'sent')

  return (
<<<<<<< Updated upstream
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="mx-auto w-full max-w-6xl space-y-4 p-4 sm:p-6">
        <Header view={view} />
        <VehicleSummary view={view} />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-4">
            {view.is_ready && <ReadyCard payUrl={view.pay_url} />}
            <JourneyCard steps={view.timeline} stage={view.stage} />
            {undecided.length > 0 && (
              <section aria-label={t('decision.title')} className="space-y-3">
                <h2 className="text-base font-semibold text-ink">{t('decision.title')}</h2>
                {undecided.map((line) => (
                  <DecisionCard key={line.id} line={line} token={token} />
                ))}
              </section>
            )}
            <ServiceTimeline steps={view.timeline} stage={view.stage} />
            <Receipt lines={decided} />
            {view.wrapup && <WrapupCard wrapup={view.wrapup} token={token} view={view} />}
          </div>
          <div className="space-y-4">
            <StatusHero view={view} />
            <EtdCard view={view} token={token} />
            <QuickInfo view={view} />
          </div>
        </div>
        <Footer token={token} optedIn={view.customer.sms_opt_in} />
        <AskChat token={token} questions={view.questions} advisorName={view.advisor?.display_name} />
      </div>
=======
    <div className="space-y-4">
      <Header view={view} token={token} />
      {view.is_ready && <ReadyCard view={view} token={token} />}
      <EtdCard view={view} token={token} />
      <Timeline steps={view.timeline} stage={view.stage} />
      {undecided.length > 0 && (
        <section aria-label={t('decision.title')} className="space-y-3">
          <h2 className="text-base font-semibold text-ink">{t('decision.title')}</h2>
          {undecided.map((line) => (
            <DecisionCard key={line.id} line={line} token={token} />
          ))}
        </section>
      )}
      <Receipt lines={decided} />
      {view.wrapup && <WrapupCard wrapup={view.wrapup} token={token} view={view} />}
      <AskBox token={token} questions={view.questions} />
      <Footer token={token} optedIn={view.customer.sms_opt_in} />
>>>>>>> Stashed changes
    </div>
  )
}

export default function CustomerPage() {
  const { token = '' } = useParams()
  const { i18n } = useTranslation()
  const query = useQuery({ queryKey: queryKeys.customer(token), queryFn: () => customerApi.get(token), enabled: token !== '' })
  useRoLive(query.data?.ro_id)

  // The tracker is English-only: ignore the customer's saved language.
  useEffect(() => {
    void i18n.changeLanguage('en')
  }, [i18n])

  return (
    <main className="min-h-screen bg-gradient-to-b from-[#eef9f5] to-[#f7fbfa]">
      <QueryState query={query}>{(view) => <CustomerView view={view} token={token} />}</QueryState>
    </main>
  )
}
