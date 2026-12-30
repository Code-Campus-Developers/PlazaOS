import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/tenant/payments/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'
import { initializeTransaction } from '@/lib/paystack'

vi.mock('@/lib/receipt-token', () => ({ buildReceiptUrl: vi.fn(() => 'http://localhost/receipt') }))
vi.mock('@/lib/paystack', () => ({ initializeTransaction: vi.fn(), paystackCurrency: vi.fn(() => 'NGN') }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    payment: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    rentCharge: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}))
vi.mock('@/lib/reconcile-pending-payment', () => ({ reconcileStalePendingPayment: vi.fn(async () => 'active') }))

const TENANT_ID = '507f1f77bcf86cd799439011'
const OTHER_TENANT_ID = '507f1f77bcf86cd799439099'

function tenantRequest(body: unknown, tenantId = TENANT_ID) {
  const token = signToken({ sub: tenantId, role: 'tenant' })
  return new NextRequest('http://localhost/api/tenant/payments', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('POST /tenant/payments', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: TENANT_ID, name: 'Jane', email: 'jane@example.com', unitId: 'unit-1', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.payment.findFirst).mockResolvedValue(null as never)
  })

  it("rejects a rentChargeId that does not belong to the authenticated tenant", async () => {
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue({ id: 'rc-1', tenantId: OTHER_TENANT_ID, amount: 1200, status: 'due' } as never)

    const response = await POST(tenantRequest({ rentChargeId: 'rc-1' }), undefined as never)

    expect(response.status).toBe(404)
    expect(prisma.payment.create).not.toHaveBeenCalled()
    expect(initializeTransaction).not.toHaveBeenCalled()
  })

  it('rejects a request body that tries to smuggle an amount field', async () => {
    const response = await POST(tenantRequest({ rentChargeId: 'rc-1', amount: 1 }), undefined as never)

    expect(response.status).toBe(400)
    expect(prisma.payment.create).not.toHaveBeenCalled()
  })

  it("always charges the RentCharge's own amount, never a client-supplied value", async () => {
    const rentCharge = { id: 'rc-1', period: '2026-08-01 to 2027-07-31', tenantId: TENANT_ID, amount: 1200, status: 'due' }
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue(rentCharge as never)
    vi.mocked(prisma.payment.create).mockResolvedValue({ id: 'payment-1' } as never)
    vi.mocked(prisma.payment.update).mockResolvedValue({ id: 'payment-1' } as never)
    vi.mocked(initializeTransaction).mockResolvedValue({ reference: 'plazaos-payment-1', authorization_url: 'https://paystack.test/pay', access_code: 'access-1' } as never)

    const response = await POST(tenantRequest({ rentChargeId: 'rc-1' }), undefined as never)

    expect(response.status).toBe(200)
    expect(prisma.payment.create).toHaveBeenCalledWith({ data: expect.objectContaining({ amount: 1200 }) })
    expect(initializeTransaction).toHaveBeenCalledWith(expect.objectContaining({ amount: 1200 }))
  })

  it('rejects paying an already-paid RentCharge', async () => {
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue({ id: 'rc-1', period: '2026-08-01 to 2027-07-31', tenantId: TENANT_ID, amount: 1200, status: 'paid' } as never)

    const response = await POST(tenantRequest({ rentChargeId: 'rc-1' }), undefined as never)

    expect(response.status).toBe(409)
    expect(prisma.payment.create).not.toHaveBeenCalled()
  })

  it('refuses to start a second payment while one is already in flight for the same charge', async () => {
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue({ id: 'rc-1', period: '2026-08-01 to 2027-07-31', tenantId: TENANT_ID, amount: 1200, status: 'due' } as never)
    vi.mocked(prisma.payment.findFirst).mockResolvedValue({ id: 'payment-0', status: 'pending' } as never)

    const response = await POST(tenantRequest({ rentChargeId: 'rc-1' }), undefined as never)

    expect(response.status).toBe(409)
    expect(prisma.payment.create).not.toHaveBeenCalled()
    expect(initializeTransaction).not.toHaveBeenCalled()
  })

  it('records the currency the payment was taken in', async () => {
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue({ id: 'rc-1', period: '2026-08-01 to 2027-07-31', tenantId: TENANT_ID, amount: 1200, status: 'due' } as never)
    vi.mocked(prisma.payment.create).mockResolvedValue({ id: 'payment-1' } as never)
    vi.mocked(prisma.payment.update).mockResolvedValue({ id: 'payment-1' } as never)
    vi.mocked(initializeTransaction).mockResolvedValue({ reference: 'plazaos-payment-1', authorization_url: 'https://paystack.test/pay', access_code: 'access-1' } as never)

    await POST(tenantRequest({ rentChargeId: 'rc-1' }), undefined as never)

    expect(prisma.payment.create).toHaveBeenCalledWith({ data: expect.objectContaining({ currency: 'NGN' }) })
  })

  it('rejects a legacy monthly charge even when referenced directly', async () => {
    vi.mocked(prisma.rentCharge.findUnique).mockResolvedValue({
      id: 'rc-1',
      period: '2026-08',
      tenantId: TENANT_ID,
      amount: 1200,
      status: 'due',
    } as never)

    const response = await POST(tenantRequest({ rentChargeId: 'rc-1' }), undefined as never)

    expect(response.status).toBe(400)
    expect(prisma.payment.create).not.toHaveBeenCalled()
    expect(initializeTransaction).not.toHaveBeenCalled()
  })
})
