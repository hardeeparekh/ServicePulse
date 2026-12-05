import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { customerApi } from '../../api/endpoints'
import type { CustomerRoView, Language } from '../../api/types'
import { Button } from '../../components/Button'
import { QueryState } from '../../components/QueryState'
import { queryKeys } from '../../lib/queryKeys'
import { useRoLive } from '../../lib/realtime'
import { AskBox } from './AskBox'
import { DecisionCard } from './DecisionCard'
import { EtdCard } from './EtdCard'
import { ReadyCard } from './ReadyCard'
import { Receipt } from './Receipt'
import { Timeline } from './Timeline'
import { useCustomerCache } from './useCustomerCache'
import { WrapupCard } from './WrapupCard'

function Header({ view, token }: { view: CustomerRoView; token: string }) {
  const { t } = useTranslation()
  const setView = useCustomerCache(token)
  const { vehicle } = view
  const vehicleName = [vehicle.year, vehicle.make, vehicle.model, vehicle.trim].filter(Boolean).join(' ')

  const changeLanguage = useMutation({
    mutationFn: (language: Language) => customerApi.setLanguage(token, language),
    onSuccess: (_ok, language) => setView({ ...view, customer: { ...view.customer, language } }),
  })

  return (
    <header className="flex items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold text-ink">{vehicleName}</h1>
        <p className="text-sm text-ink-secondary">{view.dealership.name}</p>
        {view.advisor && <p className="text-sm text-ink-secondary">{t('header.advisor', { name: view.advisor.display_name })}</p>}
      </div>
      <div role="group" aria-label={t('header.language')} className="flex shrink-0 overflow-hidden rounded-lg border border-line-strong">
        {(['en', 'es'] as const).map((lang) => (
          <button
            key={lang}
            type="button"
            aria-pressed={view.customer.language === lang}
            disabled={changeLanguage.isPending}
            onClick={() => changeLanguage.mutate(lang)}
            className={`min-h-10 min-w-12 px-3 text-sm font-semibold ${
              view.customer.language === lang ? 'bg-primary text-primary-fg' : 'bg-surface-raised text-ink-secondary hover:bg-surface-muted'
            }`}
          >
            {lang.toUpperCase()}
          </button>
        ))}
      </div>
    </header>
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
    <div className="space-y-4">
      <Header view={view} token={token} />
      {view.is_ready && <ReadyCard payUrl={view.pay_url} />}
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
    </div>
  )
}

export default function CustomerPage() {
  const { token = '' } = useParams()
  const { i18n } = useTranslation()
  const query = useQuery({ queryKey: queryKeys.customer(token), queryFn: () => customerApi.get(token), enabled: token !== '' })
  const language = query.data?.customer.language
  useRoLive(query.data?.ro_id)

  useEffect(() => {
    if (language) void i18n.changeLanguage(language)
  }, [language, i18n])

  useEffect(
    () => () => {
      void i18n.changeLanguage('en')
    },
    [i18n],
  )

  return (
    <main className="mx-auto min-h-screen max-w-md p-4">
      <QueryState query={query}>{(view) => <CustomerView view={view} token={token} />}</QueryState>
    </main>
  )
}
