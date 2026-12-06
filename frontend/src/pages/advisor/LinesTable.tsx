import { useTranslation } from 'react-i18next'
import type { EstimateLineView, LineStatus } from '../../api/types'
import { Card } from '../../components/Card'
import { SeverityChip } from '../../components/SeverityChip'
import { formatCents } from '../../lib/format'

const STATUS_STYLE: Partial<Record<LineStatus, string>> = {
  completed: 'text-ok-fg',
  approved: 'text-brand-700',
  declined: 'text-danger-fg',
  deferred: 'text-warn-fg',
}

/** Lines the customer is paying for: what the total row adds up. */
const BILLED: LineStatus[] = ['approved', 'completed']

export function LinesTable({ lines }: { lines: EstimateLineView[] }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const billed = lines.filter((l) => BILLED.includes(l.status)).reduce((sum, l) => sum + l.total_cents, 0)

  return (
    <Card>
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">{t('advisor.allLines')}</h2>
        <span className="text-xs text-muted">{lines.length}</span>
      </header>
      <table className="mt-2 w-full text-left text-sm">
        <thead className="sr-only">
          <tr>
            <th>{t('advisor.description')}</th>
            <th>{t('advisor.severity')}</th>
            <th>{t('advisor.status')}</th>
            <th>{t('advisor.total')}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id} className="border-t border-line first:border-t-0">
              <td className="py-2 pr-3">
                <p className="font-medium text-ink">{line.description}</p>
                <p className="font-mono text-[11px] text-muted">{line.op_code}</p>
              </td>
              <td className="py-2 pr-3"><SeverityChip severity={line.severity} /></td>
              <td className={`py-2 pr-3 text-xs font-medium ${STATUS_STYLE[line.status] ?? 'text-ink-secondary'}`}>
                {t(`lineStatus.${line.status}`)}
              </td>
              <td className="py-2 text-right font-semibold tabular-nums text-ink">{formatCents(line.total_cents, locale)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-line-strong">
            <td colSpan={3} className="pt-2 text-xs text-muted">{t('advisor.billedTotal')}</td>
            <td className="pt-2 text-right text-base font-bold tabular-nums text-ink">{formatCents(billed, locale)}</td>
          </tr>
        </tfoot>
      </table>
    </Card>
  )
}
