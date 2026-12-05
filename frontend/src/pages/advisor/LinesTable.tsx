import { useTranslation } from 'react-i18next'
import type { EstimateLineView } from '../../api/types'
import { Card } from '../../components/Card'
import { SeverityChip } from '../../components/SeverityChip'
import { formatCents } from '../../lib/format'

export function LinesTable({ lines }: { lines: EstimateLineView[] }) {
  const { t, i18n } = useTranslation()
  return (
    <Card title={t('advisor.allLines')}>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-muted">
            <tr>
              <th className="py-1 pr-3">{t('advisor.opCode')}</th>
              <th className="py-1 pr-3">{t('advisor.description')}</th>
              <th className="py-1 pr-3">{t('advisor.severity')}</th>
              <th className="py-1 pr-3">{t('advisor.status')}</th>
              <th className="py-1 text-right">{t('advisor.total')}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id} className="border-t border-line">
                <td className="py-2 pr-3 font-mono text-xs">{line.op_code}</td>
                <td className="py-2 pr-3">{line.description}</td>
                <td className="py-2 pr-3"><SeverityChip severity={line.severity} /></td>
                <td className="py-2 pr-3">{t(`lineStatus.${line.status}`)}</td>
                <td className="py-2 text-right">{formatCents(line.total_cents, i18n.language)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
