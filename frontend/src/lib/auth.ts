import { useCallback, useEffect, useState } from 'react'
import { setTokenGetter } from '../api/client'
import { supabase } from './supabase'

export type AuthState =
  | { status: 'loading' }
  | { status: 'dev' }
  | { status: 'signed_out' }
  | { status: 'signed_in'; email: string }

/** Registers the bearer token source for advisor API calls. Call once at startup. */
export function initAuth(): void {
  setTokenGetter(async () => {
    if (!supabase) return null
    const { data } = await supabase.auth.getSession()
    return data.session?.access_token ?? null
  })
}

export function useAuth(): { state: AuthState; signIn: (email: string, password: string) => Promise<string | null>; signOut: () => Promise<void> } {
  const [state, setState] = useState<AuthState>(supabase ? { status: 'loading' } : { status: 'dev' })

  useEffect(() => {
    if (!supabase) return
    const toState = (email: string | undefined): AuthState => (email ? { status: 'signed_in', email } : { status: 'signed_out' })
    void supabase.auth.getSession().then(({ data }) => setState(toState(data.session?.user.email)))
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setState(toState(session?.user.email)))
    return () => data.subscription.unsubscribe()
  }, [])

  /** Resolves to an error message, or null on success. */
  const signIn = useCallback(async (email: string, password: string): Promise<string | null> => {
    if (!supabase) return null
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return error ? error.message : null
  }, [])

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut()
  }, [])

  return { state, signIn, signOut }
}
