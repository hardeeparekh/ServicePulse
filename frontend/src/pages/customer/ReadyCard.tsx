import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { customerApi } from '../../api/endpoints'
import type { CustomerRoView, PaymentOrderResponse, PaymentVerifyBody } from '../../api/types'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ErrorMessage } from '../../components/QueryState'
import { formatCents, formatInrPaise } from '../../lib/format'
import { useCustomerCache } from './useCustomerCache'

interface RazorpayInstance {
  open: () => void
  on: (event: string, cb: () => void) => void
}

interface RazorpayOptions {
  key: string
  amount: number
  currency: string
  name: string
  description: string
  order_id: string
  prefill?: { name?: string }
  theme?: { color?: string }
  handler: (response: PaymentVerifyBody) => void
  modal?: { ondismiss?: () => void }
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance
  }
}

export function ReadyCard({ view, token }: { view: CustomerRoView; token: string }) {
  const { t, i18n } = useTranslation()
  const setView = useCustomerCache(token)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)

  const payment = view.payment
  const isPaid = payment?.status === 'paid'
  const amountCents = payment?.amount_cents ?? 0
  const amountPaise = payment?.amount_paise ?? 0

  const verify = useMutation({
    mutationFn: (body: PaymentVerifyBody) => customerApi.verifyPayment(token, body),
    onSuccess: (updated) => {
      setCheckoutError(null)
      setView(updated)
    },
  })

  const openCheckout = (order: PaymentOrderResponse) => {
    const RazorpayCtor = window.Razorpay
    if (!RazorpayCtor) {
      setCheckoutError(t('ready.sdkError'))
      return
    }
    setOpening(true)
    const rzp = new RazorpayCtor({
      key: order.key_id,
      amount: order.amount_paise,
      currency: order.currency,
      name: order.dealership_name,
      description: order.description,
      order_id: order.order_id,
      prefill: { name: order.customer_name },
      theme: { color: '#0f766e' },
      handler: (response) => {
        setOpening(false)
        verify.mutate(response)
      },
      modal: {
        ondismiss: () => setOpening(false),
      },
    })
    rzp.on('payment.failed', () => {
      setOpening(false)
      setCheckoutError(t('ready.failed'))
    })
    rzp.open()
  }

  const createOrder = useMutation({
    mutationFn: () => customerApi.createPayOrder(token),
    onSuccess: (order) => {
      setCheckoutError(null)
      openCheckout(order)
    },
  })

  const busy = createOrder.isPending || verify.isPending || opening

  return (
    <Card className="border-brand-500 bg-brand-500/10">
      <h2 className="text-lg font-semibold text-brand-700">{t('ready.title')}</h2>

      {isPaid && payment ? (
        <div className="mt-2 space-y-1">
          <p className="text-sm font-semibold text-brand-700">{t('ready.paidTitle')}</p>
          <p className="text-sm text-ink">
            {t('ready.paidAmount', {
              inr: formatInrPaise(payment.amount_paise),
              usd: formatCents(payment.amount_cents, i18n.language),
            })}
          </p>
          {payment.razorpay_payment_id && (
            <p className="text-xs text-muted">{t('ready.paymentId', { id: payment.razorpay_payment_id })}</p>
          )}
        </div>
      ) : amountPaise > 0 ? (
        <div className="mt-2 space-y-3">
          <p className="text-sm font-medium text-ink">
            {t('ready.amountDue', {
              usd: formatCents(amountCents, i18n.language),
              inr: formatInrPaise(amountPaise),
            })}
          </p>
          <Button
            type="button"
            variant="primary"
            size="lg"
            className="w-full"
            disabled={busy}
            onClick={() => createOrder.mutate()}
          >
            {t('ready.pay')}
          </Button>
          {createOrder.isError && <ErrorMessage error={createOrder.error} />}
          {verify.isError && <ErrorMessage error={verify.error} />}
          {checkoutError && (
            <p role="alert" className="text-sm text-danger-fg">
              {checkoutError}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-2 text-sm text-ink-secondary">{t('ready.noBalance')}</p>
      )}
    </Card>
  )
}
