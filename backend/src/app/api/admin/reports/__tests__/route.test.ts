import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/admin/reports/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    unit: { count: vi.fn() },
    user: { count: vi.fn() },
    payment: { groupBy: vi.fn() },
    maintenanceRequest: { groupBy: vi.fn() },
    rentCharge: { findMany: vi.fn() },
  },
}))

function adminRequest(query = 'from=2026-01-01&to=2026-01-31') {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest(`http://localhost/api/admin/reports?${query}`, {
    headers: { authorization: `Bearer ${token}` },
  })
}

describe('GET /admin/reports', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns live aggregate metrics for the selected period', async () => {
    vi.mocked(prisma.unit.count)
      .mockResolvedValueOnce(12)
      .mockResolvedValueOnce(8)
      .mockResolvedValueOnce(4)
    vi.mocked(prisma.user.count).mockResolvedValueOnce(6).mockResolvedValueOnce(5)
    vi.mocked(prisma.payment.groupBy).mockResolvedValue([
      { status: 'paid', _count: { _all: 2 }, _sum: { amount: 1500 } },
      { status: 'pending', _count: { _all: 1 }, _sum: { amount: 700 } },
    ] as never)
    vi.mocked(prisma.maintenanceRequest.groupBy).mockResolvedValue([
      { status: 'open', _count: { _all: 3 } },
      { status: 'resolved', _count: { _all: 1 } },
    ] as never)
    vi.mocked(prisma.rentCharge.findMany).mockResolvedValue([
      { period: '2026-01-01 to 2026-12-31', amount: 900 },
      { period: 'not-an-annual-charge', amount: 500 },
    ] as never)

    const response = await GET(adminRequest(), undefined as never)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json).toMatchObject({
      period: { from: '2026-01-01', to: '2026-01-31' },
      units: { total: 12, occupied: 8, vacant: 4 },
      tenants: { total: 6, active: 5 },
      payments: { paid: { count: 2, amount: 1500 }, pending: { count: 1, amount: 700 } },
      maintenance: { open: 3, inProgress: 0, resolved: 1 },
      outstandingRent: 900,
    })
    expect(prisma.payment.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: { date: { gte: '2026-01-01', lte: '2026-01-31' } },
    }))
  })

  it('rejects invalid date ranges', async () => {
    const response = await GET(adminRequest('from=2026-02-01&to=2026-01-01'), undefined as never)

    expect(response.status).toBe(400)
    expect(prisma.unit.count).not.toHaveBeenCalled()
  })

  it('rejects a tenant token', async () => {
    const token = signToken({ sub: 'tenant-1', role: 'tenant' })
    const response = await GET(
      new NextRequest('http://localhost/api/admin/reports?from=2026-01-01&to=2026-01-31', {
        headers: { authorization: `Bearer ${token}` },
      }),
      undefined as never,
    )

    expect(response.status).toBe(403)
  })
})
