import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../../lib/queryKeys'

/** Refetches one RO and the queue after an advisor action. */
export function useAdvisorRefresh(roId: string): () => Promise<void> {
  const client = useQueryClient()
  return useCallback(async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.advisorRo(roId) }),
      client.invalidateQueries({ queryKey: queryKeys.queue }),
    ])
  }, [client, roId])
}
