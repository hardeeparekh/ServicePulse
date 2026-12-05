/**
 * Subscribes to a repair order's Realtime channel, fires a DMS event through the
 * backend, and waits for the broadcast. Proves backend -> Supabase Realtime -> browser.
 * Usage: npx tsx scripts/realtime-check.ts
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries(
  readFileSync('.env', 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => {
    const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]
  }),
)
const API = env.VITE_API_BASE ?? 'http://localhost:8000/api/v1'

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error(`${path} -> ${r.status} ${await r.text()}`)
  return (await r.json()) as T
}

async function main(): Promise<void> {
  const cat = await (await fetch(`${API}/sim/catalog`)).json()
  const c = cat.customers[0]
  const ro = await post<{ ro_id: string }>('/sim/ro', {
    dealership_id: c.dealership_id, customer_id: c.id, vehicle_id: c.vehicles[0].id, promise_in_hours: 3, booked_op_codes: ['LOF'],
  })

  const supabase = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)
  const received = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no broadcast within 10 s')), 10_000)
    supabase
      .channel(`ro:${ro.ro_id}`)
      .on('broadcast', { event: 'ro.updated' }, (msg) => { clearTimeout(timer); resolve(JSON.stringify(msg.payload)) })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void post('/events', { ro_id: ro.ro_id, event_type: 'bay_assigned', source: 'dispatcher', idempotency_key: randomUUID(), payload: { bay: '1' } })
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(timer); reject(new Error(`channel ${status}`)) }
      })
  })
  console.log('ok  realtime broadcast received:', await received)
  await supabase.removeAllChannels()
}

main().catch((e) => { console.error('FAIL', e.message); process.exit(1) })
