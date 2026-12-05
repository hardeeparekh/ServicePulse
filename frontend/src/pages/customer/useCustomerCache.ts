import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { CustomerRoView } from '../../api/types'
import { queryKeys } from '../../lib/queryKeys'

/** Writes a fresh view returned by a mutation straight into the query cache. */
export function useCustomerCache(token: string): (view: CustomerRoView) => void {
  const client = useQueryClient()
  return useCallback(
    (view: CustomerRoView) => {
      client.setQueryData(queryKeys.customer(token), view)
    },
    [client, token],
  )
}
