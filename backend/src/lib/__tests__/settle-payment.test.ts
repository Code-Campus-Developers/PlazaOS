import { describe, it, expect, vi, beforeEach } from 'vitest'
import { settlePaymentByReference } from '@/lib/settle-payment'
import { prisma } from '@/lib/prisma'
import { notifyPaymentOutcome } from '@/lib/notify-payment'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    payment: { findUnique: vi.fn(), updateMany: vi.fn(), findUniqueOrThrow: vi.fn() },
    rentCharge: { updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))
vi.mock('@/lib/notify-payment', () => ({ notifyPaymentOutcome: vi.fn() }))

function makePendingPayment(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'payment-1',
    gatewayReference: 'ref-1',
    status: 'pending',
    rentChargeId: 'rent-charge-1',
    amount: 1200,
    currency: 'NGN',
    ...overrides,
  }
}

describe('settlePaymentByReference', () => {
  /** True while the simulated transaction's callback is running. */
  let inTransaction: boolean
  /** True if the notification was emitted from inside the transaction. */
  let notifiedInsideTransaction: boolean

  beforeEach(() => {
    vi.clearAllMocks()
    inTransaction = false
    notifiedInsideTransaction = false
    const tx = {
      payment: {
        updateMany: prisma.payment.updateMany,
        findUniqueOrThrow: prisma.payment.findUniqueOrThrow,
      },
      rentCharge: { updateMany: prisma.rentCharge.updateMany },
    }
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: any) => {
      inTransaction = true
      try {
        return await callback(tx)
      } finally {
        inTransaction = false
      }
    })
    vi.mocked(notifyPaymentOutcome).mockImplementation(async () => {
      if (inTransaction) notifiedInsideTransaction = true
    })
  })

  it('marks the linked RentCharge paid only when the outcome is paid', async () => {
    const payment = makePendingPayment()
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.payment.findUniqueOrThrow).mockResolvedValue({ ...payment, status: 'paid' } as never)

    const result = await settlePaymentByReference('ref-1', 'paid')

    expect(result).toEqual({ settled: true, outcome: 'paid' })
    expect(prisma.rentCharge.updateMany).toHaveBeenCalledWith({
      where: { id: 'rent-charge-1', status: { not: 'paid' } },
      data: { status: 'paid' },
    })
    expect(notifyPaymentOutcome).toHaveBeenCalledWith(expect.objectContaining({ status: 'paid' }), 'paid')
  })

  it('writes the payment and the rent charge inside one transaction', async () => {
    const payment = makePendingPayment()
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.payment.findUniqueOrThrow).mockResolvedValue({ ...payment, status: 'paid' } as never)

    await settlePaymentByReference('ref-1', 'paid')

    // A crash between the two writes would leave a `paid` payment against an
    // unpaid rent charge — a tenant billed for rent they already paid, with
    // no way to re-settle it. One transaction rules that out.
    expect(prisma.$transaction).toHaveBeenCalledOnce()
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'payment-1', status: 'pending' },
      data: { status: 'paid' },
    })
    expect(prisma.payment.findUniqueOrThrow).toHaveBeenCalledWith({ where: { id: 'payment-1' } })
  })

  it('notifies only after the transaction has committed', async () => {
    const payment = makePendingPayment()
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.payment.findUniqueOrThrow).mockResolvedValue({ ...payment, status: 'paid' } as never)

    await settlePaymentByReference('ref-1', 'paid')

    // The notification does network I/O, which must never happen inside a
    // transaction.
    expect(notifiedInsideTransaction).toBe(false)
  })

  it('never marks the RentCharge paid on a failed outcome', async () => {
    const payment = makePendingPayment()
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.payment.findUniqueOrThrow).mockResolvedValue({ ...payment, status: 'failed' } as never)

    await settlePaymentByReference('ref-1', 'failed')

    expect(prisma.rentCharge.updateMany).not.toHaveBeenCalled()
  })

  it('repairs a paid payment whose rent charge is still unpaid', async () => {
    // A payment marked `paid` against an unpaid charge is a tenant who owes
    // rent they already paid, and it can never be re-settled because the
    // payment is no longer `pending`.
    const payment = makePendingPayment({ status: 'paid' })
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)

    const result = await settlePaymentByReference('ref-1', 'paid')

    expect(result).toEqual({ settled: false, reason: 'already-settled' })
    expect(prisma.rentCharge.updateMany).toHaveBeenCalledWith({
      where: { id: 'rent-charge-1', status: { not: 'paid' } },
      data: { status: 'paid' },
    })
    // The repair is idempotent, so no second notification is sent.
    expect(notifyPaymentOutcome).not.toHaveBeenCalled()
  })

  it('is a no-op (idempotent) once a failed payment is no longer pending', async () => {
    const payment = makePendingPayment({ status: 'failed' })
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)

    // Simulates a duplicate/replayed Paystack webhook for an already-settled payment.
    const result = await settlePaymentByReference('ref-1', 'paid')

    expect(result).toEqual({ settled: false, reason: 'already-settled' })
    expect(prisma.payment.updateMany).not.toHaveBeenCalled()
    expect(prisma.rentCharge.updateMany).not.toHaveBeenCalled()
    expect(notifyPaymentOutcome).not.toHaveBeenCalled()
  })

  it('is a no-op for an unknown gateway reference', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(null as never)

    const result = await settlePaymentByReference('unknown-ref', 'paid')

    expect(result).toEqual({ settled: false, reason: 'unknown' })
    expect(prisma.payment.updateMany).not.toHaveBeenCalled()
    expect(prisma.rentCharge.updateMany).not.toHaveBeenCalled()
    expect(notifyPaymentOutcome).not.toHaveBeenCalled()
  })

  it('only one of several concurrent settles wins the transition', async () => {
    const payment = makePendingPayment()
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)
    // The second caller loses the conditional update because the payment is
    // no longer 'pending'.
    vi.mocked(prisma.payment.updateMany)
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 })
    vi.mocked(prisma.payment.findUniqueOrThrow).mockResolvedValue({ ...payment, status: 'paid' } as never)

    const [first, second] = await Promise.all([
      settlePaymentByReference('ref-1', 'paid'),
      settlePaymentByReference('ref-1', 'paid'),
    ])

    expect(first.settled).toBe(true)
    expect(second.settled).toBe(false)
    expect(notifyPaymentOutcome).toHaveBeenCalledTimes(1)
  })

  describe('gateway verification', () => {
    beforeEach(() => {
      vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 })
    })

    it('refuses to settle when the gateway amount does not match', async () => {
      const payment = makePendingPayment()
      vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)

      const result = await settlePaymentByReference('ref-1', 'paid', { amountSubunit: 999_99 })

      expect(result.settled).toBe(false)
      expect(result).toMatchObject({ reason: 'amount-mismatch' })
      // The payment must not be marked paid, and its charge must not be.
      expect(prisma.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 'payment-1', status: 'pending' },
        data: { status: 'failed', note: expect.stringContaining('Payment not applied') },
      })
      expect(prisma.rentCharge.updateMany).not.toHaveBeenCalled()
    })

    it('notifies the tenant and the administrator about a refused settlement', async () => {
      // A charge that was captured but not applied must never be silent, or
      // the money is simply lost and nobody knows to reconcile it.
      const payment = makePendingPayment()
      vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)

      await settlePaymentByReference('ref-1', 'paid', { amountSubunit: 999_99 })

      expect(notifyPaymentOutcome).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'payment-1' }),
        'failed',
        expect.stringContaining('Payment not applied'),
      )
    })

    it('refuses to settle when the currency does not match', async () => {
      const payment = makePendingPayment()
      vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)

      const result = await settlePaymentByReference('ref-1', 'paid', { currency: 'USD' })

      expect(result).toMatchObject({ settled: false, reason: 'currency-mismatch' })
      expect(prisma.payment.updateMany).not.toHaveBeenCalled()
    })

    it('refuses to settle when the gateway status is not a success', async () => {
      const payment = makePendingPayment()
      vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)

      const result = await settlePaymentByReference('ref-1', 'paid', { status: 'failed' })

      expect(result).toMatchObject({ settled: false, reason: 'status-mismatch' })
      expect(prisma.payment.updateMany).not.toHaveBeenCalled()
    })

    it('settles when the gateway amount and currency match', async () => {
      const payment = makePendingPayment()
      vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)
      vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 })
      vi.mocked(prisma.payment.findUniqueOrThrow).mockResolvedValue({ ...payment, status: 'paid' } as never)

      const result = await settlePaymentByReference('ref-1', 'paid', {
        amountSubunit: 1200 * 100,
        currency: 'NGN',
        status: 'success',
      })

      expect(result).toEqual({ settled: true, outcome: 'paid' })
      expect(prisma.rentCharge.updateMany).toHaveBeenCalled()
    })
  })
})
