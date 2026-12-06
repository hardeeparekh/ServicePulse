import { useTranslation } from 'react-i18next'
import type { Finding } from '../../api/types'
import { Card } from '../../components/Card'
import { SeverityChip } from '../../components/SeverityChip'
import { unitLabel } from '../../lib/format'

const SPEC_STYLE: Record<Finding['spec_check'], string> = {
  pass: 'tint-ok',
  mismatch: 'tint-warn',
  no_spec: 'bg-surface-muted text-muted',
}

export function FindingsTable({ findings }: { findings: Finding[] }) {
  const { t } = useTranslation()
  return (
    <Card className="h-full">
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">{t('advisor.findings')}</h2>
        {findings.length > 0 && <span className="text-xs text-muted">{findings.length}</span>}
      </header>
      {findings.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{t('advisor.noFindings')}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {findings.map((f) => {
            const unit = unitLabel(f.reading_unit)
            return (
              <li key={f.id} className={`flex items-center gap-3 py-2 first:pt-0 last:pb-0 ${f.spec_check === 'mismatch' ? 'rounded-md bg-warn-bg px-2' : ''}`}>
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-xs text-ink">{f.op_code}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {t('advisor.readingVsLimit')}:{' '}
                    <span className="font-medium text-ink-secondary">
                      {f.reading === null ? t('common.none') : `${f.reading} ${unit}`}
                      {f.spec_limit !== null && ` / ${f.spec_limit} ${unit}`}
                    </span>
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <SeverityChip severity={f.tech_severity} />
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${SPEC_STYLE[f.spec_check]}`}>
                    {t(`specCheck.${f.spec_check}`)}
                  </span>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}
