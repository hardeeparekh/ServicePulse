import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ApiError } from './api/errors'
import AdvisorPage from './pages/advisor/AdvisorPage'
import CustomerPage from './pages/customer/CustomerPage'
import HomePage from './pages/HomePage'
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

function NotFound() {
  const { t } = useTranslation()
  return <p className="p-8 text-center text-ink-secondary">{t('app.notFound')}</p>
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/c/:token" element={<CustomerPage />} />
          <Route path="/advisor" element={<AdvisorPage />} />
          <Route path="/sim" element={<SimPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
