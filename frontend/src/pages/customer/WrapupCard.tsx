import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { customerApi } from '../../api/endpoints'
import type { CustomerRoView } from '../../api/types'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ErrorMessage } from '../../components/QueryState'
import { formatDate } from '../../lib/format'
import { useCustomerCache } from './useCustomerCache'

type Wrapup = NonNullable<CustomerRoView['wrapup']>

export function WrapupCard({ wrapup, token, view }: { wrapup: Wrapup; token: string; view: CustomerRoView }) {
  const { t, i18n } = useTranslation()
  const setView = useCustomerCache(token)

  const rate = useMutation({
    mutationFn: (score: number) => customerApi.rate(token, { clarity_score: score }),
    onSuccess: () => setView({ ...view, wrapup: { ...wrapup, rated: true } }),
  })

  return (
    <Card title={t('wrapup.title')}>
      {wrapup.completed.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-ink">{t('wrapup.completed')}</h3>
          <ul className="mt-1 list-disc pl-5 text-sm text-ink-secondary">
            {wrapup.completed.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      )}
      {wrapup.deferred.length > 0 && (
        <section className="mt-3">
          <h3 className="text-sm font-semibold text-ink">{t('wrapup.deferred')}</h3>
          <ul className="mt-1 list-disc pl-5 text-sm text-ink-secondary">
            {wrapup.deferred.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="mt-1 text-sm text-brand-700">{t('wrapup.remind')}</p>
        </section>
      )}
      {wrapup.next_service_due && (
        <p className="mt-3 text-sm text-ink-secondary">{t('wrapup.nextService', { date: formatDate(wrapup.next_service_due, i18n.language) })}</p>
      )}

      <div className="mt-4 border-t border-line pt-3">
        {wrapup.rated ? (
          <p role="status" className="text-sm font-medium text-brand-700">
            {t('wrapup.thanks')}
          </p>
        ) : (
          <fieldset>
            <legend className="text-sm font-medium text-ink">{t('wrapup.rate')}</legend>
            <div className="mt-2 grid grid-cols-5 gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <Button key={n} variant="secondary" size="lg" disabled={rate.isPending} onClick={() => rate.mutate(n)} aria-label={t('wrapup.score', { n })}>
                  {n}
                </Button>
              ))}
            </div>
            <p className="mt-1 flex justify-between text-xs text-muted">
              <span>{t('wrapup.unclear')}</span>
              <span>{t('wrapup.clear')}</span>
            </p>
          </fieldset>
        )}
        {rate.isError && <div className="mt-2"><ErrorMessage error={rate.error} /></div>}
      </div>
    </Card>
  )
}
