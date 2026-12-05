import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ApiError } from './api/errors'
import AdvisorPage from './pages/advisor/AdvisorPage'
import CustomerPage from './pages/customer/CustomerPage'
import SimPage from './pages/sim/SimPage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 2000,
      refetchOnWindowFocus: false,
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
    },
  },
})

function Home() {
  const { t } = useTranslation()
  const link = 'rounded-lg border border-line bg-surface-raised px-4 py-3 text-center font-semibold text-ink shadow-card hover:border-brand-500'
  return (
    <main className="mx-auto mt-24 max-w-sm space-y-3 p-4">
      <h1 className="text-2xl font-bold text-ink">{t('app.name')}</h1>
      <p className="text-sm text-ink-secondary">{t('app.tagline')}</p>
      <nav className="grid gap-2">
        <Link to="/advisor" className={link}>{t('app.advisor')}</Link>
        <Link to="/sim" className={link}>{t('app.sim')}</Link>
      </nav>
    </main>
  )
}

function NotFound() {
  const { t } = useTranslation()
  return <p className="p-8 text-center text-ink-secondary">{t('app.notFound')}</p>
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/c/:token" element={<CustomerPage />} />
          <Route path="/advisor" element={<AdvisorPage />} />
          <Route path="/sim" element={<SimPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
