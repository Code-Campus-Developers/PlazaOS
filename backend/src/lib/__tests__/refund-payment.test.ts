import { describe, it, expect, vi, beforeEach } from 'vitest'
import { refundPaymentByReference } from '@/lib/refund-payment'
import { prisma } from '@/lib/prisma'
import { notifyPaymentOutcome } from '@/lib/notify-payment'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    payment: { findUnique: vi.fn(), updateMany: vi.fn(), findUniqueOrThrow: vi.fn() },
    rentCharge: { findUnique: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
}))
vi.mock('@/lib/notify-payment', () => ({ notifyPaymentOutcome: vi.fn() }))

function makePaidPayment(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'payment-1',
    gatewayReference: 'ref-1',
    status: 'paid',
    rentChargeId: 'rent-charge-1',
    amount: 1200,
    currency: 'NGN',
    note: undefined,
    ...overrides,
  }
}

function makeCharge(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'rent-charge-1',
    status: 'paid',
    dueDate: '2999-01-01',
    ...overrides,
  }
}

describe('refundPaymentByReference', () => {
  let inTransaction: boolean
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
      rentCharge: { findUnique: prisma.rentCharge.findUnique, update: prisma.rentCharge.update },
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

  it('does nothing for an unknown gateway reference', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(null as never)

    const result = await refundPaymentByReference('unknown-ref')

    expect(result).toEqual({ refunded: false, reason: 'unknown' })
    expect(prisma.payment.updateMany).not.toHaveBeenCalled()
    expect(notifyPaymentOutcome).not.toHaveBeenCalled()
  })

  it('does not refund a payment that was never paid', async () => {
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(makePaidPayment({ status: 'pending' }) as never)

    const result = await refundPaymentByReference('ref-1')

    expect(result).toEqual({ refunded: false, reason: 'not-paid' })
    expect(prisma.payment.updateMany).not.toHaveBeenCalled()
    expect(prisma.rentCharge.findUnique).not.toHaveBeenCalled()
  })

  it('reverses a fully refunded payment and puts its rent charge back to owing', async () => {
    // Without this, the tenant gets their money back *and* keeps a paid rent
    // charge and a receipt for it.
    const payment = makePaidPayment()
    const charge = makeCharge()
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.payment.findUniqueOrThrow).mockResolvedValue({ ...payment, status: 'refunded' } as never)
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue(charge as never)
    vi.mocked(prisma.rentCharge.update).mockResolvedValue({ ...charge, status: 'due' } as never)

    const result = await refundPaymentByReference('ref-1', 1200 * 100)

    expect(result).toEqual({ refunded: true })
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'payment-1', status: 'paid' },
      data: { status: 'refunded', note: 'Refunded by the payment gateway.' },
    })
    expect(prisma.rentCharge.update).toHaveBeenCalledWith({
      where: { id: 'rent-charge-1' },
      data: { status: 'due' },
    })
    expect(notifyPaymentOutcome).toHaveBeenCalledWith(expect.objectContaining({ status: 'refunded' }), 'refunded')
  })

  it('marks an overdue charge overdue again after a refund', async () => {
    const payment = makePaidPayment()
    const charge = makeCharge({ dueDate: '2000-01-01' })
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.payment.findUniqueOrThrow).mockResolvedValue({ ...payment, status: 'refunded' } as never)
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue(charge as never)
    vi.mocked(prisma.rentCharge.update).mockResolvedValue({ ...charge, status: 'overdue' } as never)

    await refundPaymentByReference('ref-1', 1200 * 100)

    expect(prisma.rentCharge.update).toHaveBeenCalledWith({
      where: { id: 'rent-charge-1' },
      data: { status: 'overdue' },
    })
  })

  it('writes the payment and the rent charge in one transaction', async () => {
    const payment = makePaidPayment()
    const charge = makeCharge()
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.payment.findUniqueOrThrow).mockResolvedValue({ ...payment, status: 'refunded' } as never)
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue(charge as never)
    vi.mocked(prisma.rentCharge.update).mockResolvedValue({ ...charge, status: 'due' } as never)

    await refundPaymentByReference('ref-1', 1200 * 100)

    // A crash between the two writes would leave a refunded payment against a
    // charge that still says paid.
    expect(prisma.$transaction).toHaveBeenCalledOnce()
    expect(prisma.rentCharge.findUnique).toHaveBeenCalledWith({ where: { id: 'rent-charge-1' } })
    expect(prisma.rentCharge.update).toHaveBeenCalledOnce()
  })

  it('notifies only after the transaction has committed', async () => {
    const payment = makePaidPayment()
    const charge = makeCharge()
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.payment.findUniqueOrThrow).mockResolvedValue({ ...payment, status: 'refunded' } as never)
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue(charge as never)
    vi.mocked(prisma.rentCharge.update).mockResolvedValue({ ...charge, status: 'due' } as never)

    await refundPaymentByReference('ref-1', 1200 * 100)

    expect(notifiedInsideTransaction).toBe(false)
  })

  it('leaves the rent charge paid for a partial refund', async () => {
    // Only part of the money came back, so the rent is still owed in full.
    const payment = makePaidPayment()
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)

    const result = await refundPaymentByReference('ref-1', 500 * 100)

    expect(result).toEqual({ refunded: false, reason: 'partial-refund' })
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'payment-1', status: 'paid' },
      data: { note: expect.stringContaining('Partial refund of 500 NGN') },
    })
    expect(prisma.rentCharge.findUnique).not.toHaveBeenCalled()
    expect(notifyPaymentOutcome).not.toHaveBeenCalled()
  })

  it('keeps an existing note when recording a partial refund', async () => {
    const payment = makePaidPayment({ note: 'Paid in cash at the office.' })
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)

    await refundPaymentByReference('ref-1', 500 * 100)

    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'payment-1', status: 'paid' },
      data: { note: expect.stringContaining('Paid in cash at the office.') },
    })
  })

  it('is a no-op when the refund is replayed', async () => {
    const payment = makePaidPayment({ status: 'refunded' })
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)

    const result = await refundPaymentByReference('ref-1', 1200 * 100)

    expect(result).toEqual({ refunded: false, reason: 'already-refunded' })
    expect(prisma.payment.updateMany).not.toHaveBeenCalled()
    expect(notifyPaymentOutcome).not.toHaveBeenCalled()
  })

  it('is a no-op when another refund already won the transition', async () => {
    const payment = makePaidPayment()
    vi.mocked(prisma.payment.findUnique).mockResolvedValue(payment as never)
    // The conditional update finds no `paid` payment any more.
    vi.mocked(prisma.payment.updateMany).mockResolvedValue({ count: 0 })

    const result = await refundPaymentByReference('ref-1', 1200 * 100)

    expect(result).toEqual({ refunded: false, reason: 'already-refunded' })
    expect(prisma.rentCharge.findUnique).not.toHaveBeenCalled()
    expect(notifyPaymentOutcome).not.toHaveBeenCalled()
  })
})
