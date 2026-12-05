import { useTranslation } from 'react-i18next'
import type { CustomerStep, Stage, TimelineStep } from '../../api/types'
import { Card } from '../../components/Card'

interface TimelineProps {
  steps: TimelineStep[]
  stage: Stage
}

export function Timeline({ steps, stage }: TimelineProps) {
  const { t } = useTranslation()
  const label = (step: CustomerStep) => t(`timeline.${step}`)

  return (
    <Card title={t('timeline.title')}>
      <ol aria-live="polite" className="space-y-0">
        {steps.map((s, i) => {
          const reached = s.reached_at !== null && !s.current
          const last = i === steps.length - 1
          return (
            <li key={s.step} className="relative flex gap-3 pb-5 last:pb-0" aria-current={s.current ? 'step' : undefined}>
              {!last && <span aria-hidden className={`absolute left-[11px] top-6 h-full w-0.5 ${reached ? 'bg-brand-500' : 'bg-surface-muted'}`} />}
              <span
                aria-hidden
                className={`relative z-10 mt-0.5 h-6 w-6 shrink-0 rounded-full border-2 ${
                  s.current
                    ? 'animate-pulse border-brand-500 bg-brand-500/20 ring-4 ring-brand-500/30'
                    : reached
                      ? 'border-brand-500 bg-brand-500'
                      : 'border-line-strong bg-surface-raised'
                }`}
              />
              <div>
                <p className={`text-base ${s.current ? 'font-semibold text-ink' : reached ? 'text-ink' : 'text-muted'}`}>
                  {label(s.step)}
                  <span className="sr-only">
                    {' '}
                    {s.current ? t('timeline.srCurrent') : reached ? t('timeline.srDone') : t('timeline.srUpcoming')}
                  </span>
                </p>
                {s.step === 'repair' && stage === 'parts_hold' && s.current && (
                  <p className="text-sm text-warn-fg">{t('timeline.partsHold')}</p>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </Card>
  )
}
