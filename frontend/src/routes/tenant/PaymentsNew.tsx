import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, Input, Select, StatusBadge, Text } from '../../components'
import { usePayments } from '../../hooks/usePayments'
import { useRentCharges } from '../../hooks/useRentCharges'
import { paymentService } from '../../lib/services/paymentService'
import type { RentChargeStatus } from '../../lib/services/rentChargeService'
import { formatNaira } from '../../lib/formatNaira'
import { loadPaystackPopup, openPaystackPopup } from '../../lib/paystack-popup'

const statusVariant: Record<RentChargeStatus, 'success' | 'warning' | 'danger' | 'info'> = {
  paid: 'success',
  due: 'warning',
  overdue: 'danger',
  upcoming: 'info',
}

export function PaymentsNew() {
  const { data, isLoading } = useRentCharges()
  const { payMutation } = usePayments()
  const queryClient = useQueryClient()
  const [selectedId, setSelectedId] = useState('')
  const [amount, setAmount] = useState('')
  const [launchError, setLaunchError] = useState<string | null>(null)
  const [isStartingCheckout, setIsStartingCheckout] = useState(false)
  const [reference, setReference] = useState('')
  const [paymentStatus, setPaymentStatus] = useState<'pending' | 'paid' | 'failed' | null>(null)

  const rentCharges = data?.data ?? []
  const firstChargeId = rentCharges.find((charge) => charge.status !== 'upcoming')?.id ?? rentCharges[0]?.id
  useEffect(() => {
    if (!selectedId && firstChargeId) setSelectedId(firstChargeId)
  }, [firstChargeId, selectedId])

  const selected = rentCharges.find((charge) => charge.id === selectedId)
  useEffect(() => {
    if (selected) setAmount(String(selected.balance))
  }, [selectedId, selected?.balance])

  useEffect(() => {
    if (!reference) return
    let cancelled = false
    let timeout: ReturnType<typeof setTimeout>
    let attempts = 0
    const poll = async () => {
      if (cancelled || attempts >= 24) return
      attempts += 1
      try {
        const result = await paymentService.verify(reference)
        if (cancelled) return
        if (result.status === 'paid' || result.status === 'failed') {
          setPaymentStatus(result.status)
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['payments'] }),
            queryClient.invalidateQueries({ queryKey: ['rent-charges'] }),
          ])
          return
        }
      } catch {
        // The signed webhook can still settle a payment if verification is temporarily unavailable.
      }
      if (!cancelled && attempts < 24) timeout = setTimeout(poll, 5000)
    }
    timeout = setTimeout(poll, 5000)
    return () => {
      cancelled = true
      clearTimeout(timeout)
    }
  }, [reference, queryClient])

  async function onSubmit() {
    if (!selected || selected.status === 'upcoming' || isStartingCheckout || payMutation.isPending) return
    setLaunchError(null)
    setPaymentStatus(null)
    setIsStartingCheckout(true)
    try {
      await loadPaystackPopup()
      const result = await payMutation.mutateAsync({ rentChargeId: selected.id, amount: Number(amount) })
      setReference(result.reference)
      setPaymentStatus('pending')
      await openPaystackPopup(result.accessCode)
    } catch (error) {
      setLaunchError(error instanceof Error ? error.message : 'Unable to start Paystack checkout.')
    } finally {
      setIsStartingCheckout(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl">
      <Text variant="h1" className="mb-6 border-b-2 border-app-ink/15 pb-5">Make a rent payment</Text>
      <Card className="mt-4 max-w-lg">
        {isLoading ? (
          <Text variant="bodySmall">Loading rent charges…</Text>
        ) : rentCharges.length === 0 ? (
          <Text variant="bodySmall">There are no unpaid rent charges right now.</Text>
        ) : (
          <div className="flex flex-col gap-3">
            <Select
              label="Rent period"
              helperText="Choose the annual or quarterly rent period you are paying toward."
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
              options={rentCharges.map((charge) => ({
                value: charge.id,
                label: `${charge.period} — balance ${formatNaira(charge.balance)}`,
              }))}
            />
            {selected ? (
              <div className="flex flex-wrap items-center gap-2">
                <Text variant="bodySmall">Due {selected.dueDate} · Status:</Text>
                <StatusBadge variant={statusVariant[selected.status]} label={selected.status} />
                <Text variant="bodySmall" className="ml-auto">Remaining: {formatNaira(selected.balance)}</Text>
              </div>
            ) : null}
            <Input
              label="Amount to pay (₦)"
              type="number"
              min="50"
              max={selected?.balance}
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              helperText={selected && selected.balance < 50
                ? 'This balance is below Paystack’s online payment minimum. Contact the admin to settle it manually.'
                : 'Enter an amount up to the remaining balance. Partial payments are allowed.'}
              required
            />
            <div className="flex justify-end">
              <Button
                type="button"
                onClick={onSubmit}
                loading={isStartingCheckout || payMutation.isPending}
                disabled={isStartingCheckout || payMutation.isPending || !selected || selected.status === 'upcoming' || Number(amount) < 50 || Number(amount) > (selected?.balance ?? 0)}
              >
                {isStartingCheckout || payMutation.isPending ? 'Opening Paystack…' : 'Pay with Paystack'}
              </Button>
            </div>
            {selected?.status === 'upcoming' ? <Text variant="bodySmall">This rent charge is not due yet.</Text> : null}
            {launchError ? <Text variant="bodySmall" className="text-danger">{launchError}</Text> : null}
            {paymentStatus === 'pending' ? <Text variant="bodySmall" className="text-slate-500">Complete the payment in the Paystack popup. We’ll update this page when it is confirmed.</Text> : null}
            {paymentStatus === 'paid' ? <Text variant="bodySmall" className="text-success">Payment confirmed. Your remaining balance has been updated.</Text> : null}
            {paymentStatus === 'failed' ? <Text variant="bodySmall" className="text-danger">Payment was not completed. Your rent balance is unchanged.</Text> : null}
          </div>
        )}
      </Card>
    </div>
  )
}
