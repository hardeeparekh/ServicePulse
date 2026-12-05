import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'

export function LoginForm({ onSignIn }: { onSignIn: (email: string, password: string) => Promise<string | null> }) {
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(await onSignIn(email, password))
    setBusy(false)
  }

  return (
    <main data-theme="dark" className="min-h-screen bg-surface px-4 pt-24 text-ink"><div className="mx-auto max-w-sm">
      <Card title={t('advisor.signIn')}>
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          <label className="block text-sm text-ink-secondary">
            {t('advisor.email')}
            <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 block w-full rounded-lg border border-line-strong p-2" />
          </label>
          <label className="block text-sm text-ink-secondary">
            {t('advisor.password')}
            <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 block w-full rounded-lg border border-line-strong p-2" />
          </label>
          {error && <p role="alert" className="text-sm text-danger-fg">{error}</p>}
          <Button type="submit" block disabled={busy}>
            {t('advisor.signInButton')}
          </Button>
        </form>
      </Card>
    </div></main>
  )
}
