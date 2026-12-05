import type { ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/errors'
import { Button } from './Button'

export function Loading() {
  const { t } = useTranslation()
  return (
    <p role="status" className="p-6 text-center text-sm text-muted">
      {t('common.loading')}
    </p>
  )
}

export function ErrorMessage({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation()
  const message = error instanceof ApiError ? error.detail : t('common.error')
  return (
    <div role="alert" className="rounded-lg border border-danger-fg/40 p-4 text-sm tint-danger">
      <p>{message}</p>
      {onRetry && (
        <Button variant="secondary" size="md" className="mt-3" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  )
}

interface QueryStateProps<T> {
  query: UseQueryResult<T>
  children: (data: T) => ReactNode
}

/** Renders loading and error states for a query, then the children once data exists. */
export function QueryState<T>({ query, children }: QueryStateProps<T>) {
  if (query.isPending) return <Loading />
  if (query.isError) return <ErrorMessage error={query.error} onRetry={() => void query.refetch()} />
  return <>{children(query.data)}</>
}
