/**
 * Signs in an advisor through Supabase Auth and calls the advisor API with the token,
 * proving the JWKS verification path end to end.
 * Usage: ADVISOR_EMAIL=... ADVISOR_PASSWORD=... npx tsx scripts/auth-check.ts
 */
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries(
  readFileSync('.env', 'utf8').split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => {
    const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]
  }),
)
const API = env.VITE_API_BASE ?? 'http://localhost:8000/api/v1'
const email = process.env.ADVISOR_EMAIL!
const password = process.env.ADVISOR_PASSWORD!

async function main(): Promise<void> {
  const supabase = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`sign-in failed: ${error.message}`)
  const token = data.session!.access_token
  console.log('ok  supabase sign-in, token alg:', JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString()).alg)

  const res = await fetch(`${API}/advisor/me`, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error(`advisor/me -> ${res.status} ${await res.text()}`)
  const me = await res.json()
  console.log('ok  advisor/me ->', me.display_name, '@', me.dealership.name)

  const q = await fetch(`${API}/advisor/queue`, { headers: { Authorization: `Bearer ${token}` } })
  if (!q.ok) throw new Error(`advisor/queue -> ${q.status}`)
  console.log('ok  advisor/queue ->', (await q.json()).length, 'items')

  const anon = await fetch(`${API}/advisor/me`)
  console.log(anon.status === 401 ? 'ok  no token -> 401' : `FAIL no token -> ${anon.status}`)
  await supabase.auth.signOut()
}

main().catch((e) => { console.error('FAIL', e.message); process.exit(1) })
