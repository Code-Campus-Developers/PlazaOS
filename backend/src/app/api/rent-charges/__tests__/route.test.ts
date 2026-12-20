import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/rent-charges/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    rentCharge: { findMany: vi.fn(), upsert: vi.fn() },
    lease: { findFirst: vi.fn() },
  },
}))

function adminRequest(url: string) {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest(url, { headers: { authorization: `Bearer ${token}` } })
}

describe('GET /rent-charges (admin)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.lease.findFirst).mockResolvedValue(null)
  })

  it('rejects a request with no tenantId with 400', async () => {
    const response = await GET(adminRequest('http://localhost/api/rent-charges'), undefined as never)
    expect(response.status).toBe(400)
    expect(prisma.rentCharge.findMany).not.toHaveBeenCalled()
  })

  it('returns the tenant\'s non-paid rent charges sorted by dueDate', async () => {
    vi.mocked(prisma.rentCharge.findMany).mockResolvedValue([
      { id: 'rc-1', period: '2026-08-01 to 2027-07-31', amount: 1200, dueDate: '2026-08-01', status: 'due' },
    ] as never)

    const response = await GET(adminRequest('http://localhost/api/rent-charges?tenantId=tenant-1'), undefined as never)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(prisma.rentCharge.findMany).toHaveBeenCalledWith({
      where: {
        tenantId: 'tenant-1',
        status: { not: 'paid' },
        period: { contains: ' to ' },
      },
      orderBy: { dueDate: 'asc' },
    })
    expect(json.data[0]).toMatchObject({ id: 'rc-1', period: '2026-08-01 to 2027-07-31' })
  })

  it('creates a yearly charge for an active legacy lease with no charge history in that lease year', async () => {
    const lease = {
      id: 'lease-1',
      tenantId: 'tenant-1',
      unitId: 'unit-1',
      startDate: '2025-01-01',
      endDate: '2999-12-31',
      rentAmount: 1200,
    }
    vi.mocked(prisma.lease.findFirst).mockResolvedValue(lease as never)
    vi.mocked(prisma.rentCharge.upsert).mockResolvedValue({ id: 'new-charge' } as never)
    vi.mocked(prisma.rentCharge.findMany).mockResolvedValue([
      { id: 'new-charge', period: '2026-01-01 to 2026-12-31', amount: 1200, dueDate: '2026-01-01', status: 'overdue' },
    ] as never)

    const response = await GET(adminRequest('http://localhost/api/rent-charges?tenantId=tenant-1'), undefined as never)

    expect(response.status).toBe(200)
    expect(prisma.rentCharge.upsert).toHaveBeenCalledWith({
      where: { tenantId_period: { tenantId: 'tenant-1', period: expect.stringMatching(/^\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/) } },
      create: expect.objectContaining({ amount: 1200 }),
      update: {},
    })
  })

  it('does not return monthly legacy charges', async () => {
    vi.mocked(prisma.rentCharge.findMany).mockResolvedValue([
      { id: 'legacy-charge', period: '2026-08', amount: 1200, dueDate: '2026-08-01', status: 'due' },
    ] as never)

    const response = await GET(adminRequest('http://localhost/api/rent-charges?tenantId=tenant-1'), undefined as never)
    const json = await response.json()

    expect(prisma.rentCharge.findMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', status: { not: 'paid' }, period: { contains: ' to ' } },
      orderBy: { dueDate: 'asc' },
    })
    expect(json.data).toEqual([])
  })

  it('rejects a tenant-role token with 403', async () => {
    const token = signToken({ sub: 'tenant-1', role: 'tenant' })
    const response = await GET(
      new NextRequest('http://localhost/api/rent-charges?tenantId=tenant-1', { headers: { authorization: `Bearer ${token}` } }),
      undefined as never,
    )
    expect(response.status).toBe(403)
  })
})
