import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET, POST } from '@/app/api/payments/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'
import { notifyPaymentOutcome } from '@/lib/notify-payment'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    payment: { findMany: vi.fn(), count: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
    rentCharge: { findUnique: vi.fn(), update: vi.fn() },
    user: { findMany: vi.fn(), findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}))
vi.mock('@/lib/notify-payment', () => ({ notifyPaymentOutcome: vi.fn() }))
vi.mock('@/lib/reconcile-pending-payment', () => ({ reconcileStalePendingPayment: vi.fn(async () => 'active') }))

function adminGet(url: string) {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest(url, { headers: { authorization: `Bearer ${token}` } })
}

function adminPost(body: unknown) {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest('http://localhost/api/payments', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('GET /payments (admin)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns a paginated list with recordedBy admin names resolved', async () => {
    const doc = {
      id: 'payment-1',
      tenantId: 'tenant-1',
      tenantName: 'Jane Cooper',
      unitNumber: 'A-101',
      amount: 1200,
      method: 'cash',
      status: 'paid',
      date: '2026-08-01',
      note: undefined,
      recordedBy: 'admin-1',
    }
    vi.mocked(prisma.payment.findMany).mockResolvedValue([doc] as never)
    vi.mocked(prisma.payment.count).mockResolvedValue(1)
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: 'admin-1', name: 'Admin User' }] as never)

    const response = await GET(adminGet('http://localhost/api/payments'), undefined as never)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json.data[0].recordedBy).toBe('Admin User')
  })

  it('rejects an unrecognized sortBy with 400', async () => {
    const response = await GET(adminGet('http://localhost/api/payments?sortBy=notAField'), undefined as never)
    expect(response.status).toBe(400)
  })

  it('filters by status and method', async () => {
    vi.mocked(prisma.payment.findMany).mockResolvedValue([])
    vi.mocked(prisma.payment.count).mockResolvedValue(0)

    await GET(adminGet('http://localhost/api/payments?status=paid&method=cash'), undefined as never)

    expect(prisma.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'paid', method: 'cash' }),
    }))
  })
})

describe('POST /payments (admin offline payment)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.payment.findFirst).mockResolvedValue(null as never)
    const tx = { payment: { create: prisma.payment.create }, rentCharge: { update: prisma.rentCharge.update } }
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: any) => callback(tx))
  })

  it('rejects a request missing rentChargeId/method/date', async () => {
    const response = await POST(adminPost({}), undefined as never)
    expect(response.status).toBe(400)
  })

  it('rejects method:"gateway" (offline payments only)', async () => {
    const response = await POST(adminPost({ rentChargeId: 'rc-1', method: 'gateway', date: '2026-08-01' }), undefined as never)
    expect(response.status).toBe(400)
  })

  it('returns 404 when the rent charge does not exist', async () => {
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue(null as never)
    const response = await POST(adminPost({ rentChargeId: 'rc-1', method: 'cash', date: '2026-08-01' }), undefined as never)
    expect(response.status).toBe(404)
  })

  it('returns 409 when the rent charge is already paid', async () => {
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue({ id: 'rc-1', period: '2026-08-01 to 2027-07-31', status: 'paid' } as never)
    const response = await POST(adminPost({ rentChargeId: 'rc-1', method: 'cash', date: '2026-08-01' }), undefined as never)
    expect(response.status).toBe(409)
  })

  it('creates the payment from the RentCharge amount (never the request body) and marks it paid', async () => {
    const rentCharge = { id: 'rc-1', period: '2026-08-01 to 2027-07-31', status: 'due', amount: 950, tenantId: 'tenant-1', unitId: 'unit-1' }
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue(rentCharge as never)
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: 'tenant-1', name: 'Jane Cooper', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.payment.create).mockResolvedValue({ id: 'payment-1' } as never)
    vi.mocked(prisma.rentCharge.update).mockResolvedValue({ ...rentCharge, status: 'paid' } as never)

    const response = await POST(
      adminPost({ rentChargeId: 'rc-1', method: 'cash', date: '2026-08-01', note: 'paid in office' }),
      undefined as never,
    )
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json).toEqual({ success: true, id: 'payment-1' })
    expect(prisma.payment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ amount: 950, status: 'paid', rentChargeId: 'rc-1' }),
    })
    expect(prisma.rentCharge.update).toHaveBeenCalledWith({
      where: { id: 'rc-1' },
      data: { status: 'paid' },
    })
    expect(notifyPaymentOutcome).toHaveBeenCalledWith(expect.anything(), 'paid')
  })

  it('writes the payment and the rent charge in one transaction', async () => {
    const rentCharge = { id: 'rc-1', period: '2026-08-01 to 2027-07-31', status: 'due', amount: 950, tenantId: 'tenant-1', unitId: 'unit-1' }
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue(rentCharge as never)
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: 'tenant-1', name: 'Jane Cooper', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.payment.create).mockResolvedValue({ id: 'payment-1' } as never)
    vi.mocked(prisma.rentCharge.update).mockResolvedValue({ ...rentCharge, status: 'paid' } as never)

    await POST(adminPost({ rentChargeId: 'rc-1', method: 'cash', date: '2026-08-01' }), undefined as never)

    // A crash between the two writes would leave a `paid` payment against a
    // charge that is still outstanding — a tenant billed for rent they
    // already paid, with no way to re-settle it.
    expect(prisma.$transaction).toHaveBeenCalledOnce()
    expect(prisma.rentCharge.update).toHaveBeenCalledWith({
      where: { id: 'rc-1' },
      data: { status: 'paid' },
    })
  })

  it('rejects a tenant-role token with 403', async () => {
    const token = signToken({ sub: 'tenant-1', role: 'tenant' })
    const request = new NextRequest('http://localhost/api/payments', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ rentChargeId: 'rc-1', method: 'cash', date: '2026-08-01' }),
    })
    const response = await POST(request, undefined as never)
    expect(response.status).toBe(403)
  })

  it('refuses to record a second payment for the same rent charge', async () => {
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue({ id: 'rc-1', period: '2026-08-01 to 2027-07-31', status: 'due', amount: 950, tenantId: 'tenant-1' } as never)
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: 'tenant-1', name: 'Jane Cooper' } as never)
    vi.mocked(prisma.payment.findFirst).mockResolvedValue({ id: 'payment-0', status: 'pending' } as never)

    const response = await POST(
      adminPost({ rentChargeId: 'rc-1', method: 'cash', date: '2026-08-01' }),
      undefined as never,
    )

    expect(response.status).toBe(409)
    expect(prisma.payment.create).not.toHaveBeenCalled()
  })

  it('does not let a refunded payment block a legitimate new payment for the same charge', async () => {
    // A refunded payment's money came back, so the period can be paid again.
    const rentCharge = { id: 'rc-1', period: '2026-08-01 to 2027-07-31', status: 'due', amount: 950, tenantId: 'tenant-1', unitId: 'unit-1' }
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue(rentCharge as never)
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: 'tenant-1', name: 'Jane Cooper', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.payment.create).mockResolvedValue({ id: 'payment-2' } as never)
    vi.mocked(prisma.rentCharge.update).mockResolvedValue({ ...rentCharge, status: 'paid' } as never)

    const response = await POST(
      adminPost({ rentChargeId: 'rc-1', method: 'cash', date: '2026-08-01' }),
      undefined as never,
    )

    expect(response.status).toBe(200)
    // The guard only considers payments that still count against the balance.
    expect(prisma.payment.findFirst).toHaveBeenCalledWith({
      where: { rentChargeId: 'rc-1', status: { in: ['pending', 'paid'] } },
    })
  })

  it('rejects a legacy monthly charge even when referenced directly', async () => {
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue({
      id: 'rc-1',
      period: '2026-08',
      status: 'due',
      amount: 950,
      tenantId: 'tenant-1',
    } as never)

    const response = await POST(
      adminPost({ rentChargeId: 'rc-1', method: 'cash', date: '2026-08-01' }),
      undefined as never,
    )

    expect(response.status).toBe(400)
    expect(prisma.payment.create).not.toHaveBeenCalled()
  })
})
