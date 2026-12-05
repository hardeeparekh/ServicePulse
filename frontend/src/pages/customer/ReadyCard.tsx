import { useTranslation } from 'react-i18next'
import { Card } from '../../components/Card'

export function ReadyCard({ payUrl }: { payUrl: string | null }) {
  const { t } = useTranslation()
  return (
    <Card className="border-brand-500 bg-brand-500/10">
      <h2 className="text-lg font-semibold text-brand-700">{t('ready.title')}</h2>
      {payUrl && (
        <a
          href={payUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-brand-500 px-4 py-3 text-base font-medium text-white hover:bg-brand-600"
        >
          {t('ready.pay')}
        </a>
      )}
    </Card>
  )
}
