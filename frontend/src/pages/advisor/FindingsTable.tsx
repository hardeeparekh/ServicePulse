import { useTranslation } from 'react-i18next'
import type { Finding } from '../../api/types'
import { Card } from '../../components/Card'
import { SeverityChip } from '../../components/SeverityChip'
import { unitLabel } from '../../lib/format'

export function FindingsTable({ findings }: { findings: Finding[] }) {
  const { t } = useTranslation()
  return (
    <Card title={t('advisor.findings')}>
      {findings.length === 0 ? (
        <p className="text-sm text-muted">{t('advisor.noFindings')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-muted">
              <tr>
                <th className="py-1 pr-3">{t('advisor.opCode')}</th>
                <th className="py-1 pr-3">{t('advisor.techColour')}</th>
                <th className="py-1 pr-3">{t('advisor.readingVsLimit')}</th>
                <th className="py-1">{t('advisor.specCheck')}</th>
              </tr>
            </thead>
            <tbody>
              {findings.map((f) => (
                <tr key={f.id} className={f.spec_check === 'mismatch' ? 'bg-warn-bg' : ''}>
                  <td className="py-2 pr-3 font-mono text-xs">{f.op_code}</td>
                  <td className="py-2 pr-3"><SeverityChip severity={f.tech_severity} /></td>
                  <td className="py-2 pr-3">
                    {f.reading === null ? t('common.none') : `${f.reading} ${unitLabel(f.reading_unit)}`}
                    {f.spec_limit !== null && ` / ${f.spec_limit} ${unitLabel(f.reading_unit)}`}
                  </td>
                  <td className={`py-2 ${f.spec_check === 'mismatch' ? 'font-semibold text-warn-fg' : ''}`}>
                    {t(`specCheck.${f.spec_check}`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
