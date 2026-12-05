import { useEffect } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { supabase } from './supabase'
import { queryKeys } from './queryKeys'

const POLL_MS = 5000

/**
 * Subscribes to a Supabase broadcast channel and invalidates the given queries on every message.
 * Without Supabase it polls instead. Cleans up on unmount.
 */
function useLive(topic: string | undefined, event: string, keys: QueryKey[], pollWithoutTopic: boolean): void {
  const client = useQueryClient()
  const keySignature = JSON.stringify(keys)

  useEffect(() => {
    const invalidate = () => {
      for (const key of JSON.parse(keySignature) as QueryKey[]) void client.invalidateQueries({ queryKey: key })
    }
    if (supabase) {
      if (!topic) return
      const channel = supabase.channel(topic).on('broadcast', { event }, invalidate).subscribe()
      return () => {
        void supabase?.removeChannel(channel)
      }
    }
    if (!topic && !pollWithoutTopic) return
    const timer = setInterval(invalidate, POLL_MS)
    return () => clearInterval(timer)
  }, [client, topic, event, keySignature, pollWithoutTopic])
}

/** Live updates for one repair order, on channel `ro:<id>` event `ro.updated`. */
export function useRoLive(roId: string | undefined): void {
  const keys = roId ? [queryKeys.customerAll, queryKeys.advisorRo(roId)] : [queryKeys.customerAll]
  useLive(roId ? `ro:${roId}` : undefined, 'ro.updated', keys, false)
}

/** Live updates for the advisor queue, on channel `dealership:<id>` event `queue.updated`. */
export function useQueueLive(dealershipId: string | undefined): void {
  useLive(dealershipId ? `dealership:${dealershipId}` : undefined, 'queue.updated', [queryKeys.queue], true)
}
