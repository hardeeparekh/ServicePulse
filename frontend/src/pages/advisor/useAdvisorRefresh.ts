import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../../lib/queryKeys'

/** Refetches one RO (awaited) and the queue (in the background) after an advisor action. */
export function useAdvisorRefresh(roId: string): () => Promise<void> {
  const client = useQueryClient()
  return useCallback(async () => {
    // The queue is long and slow to refetch; let it update in the background so buttons free up as soon as the RO is fresh.
    void client.invalidateQueries({ queryKey: queryKeys.queue })
    await client.invalidateQueries({ queryKey: queryKeys.advisorRo(roId) })
  }, [client, roId])
}
