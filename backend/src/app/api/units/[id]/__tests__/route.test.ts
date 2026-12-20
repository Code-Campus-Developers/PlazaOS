import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { DELETE, PATCH } from '@/app/api/units/[id]/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    unit: { findUnique: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
    user: { count: vi.fn() },
    lease: { count: vi.fn() },
    rentCharge: { count: vi.fn() },
    payment: { count: vi.fn() },
    maintenanceRequest: { count: vi.fn() },
  },
}))

function adminRequest(body: unknown, method = 'PATCH') {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest('http://localhost/api/units/unit-1', {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('PATCH /units/:id', () => {
  beforeEach(() => vi.clearAllMocks())

  it('rejects moving an occupied unit to vacant without explicitly clearing the tenant', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({
      id: 'unit-1',
      status: 'occupied',
      tenantId: 'tenant-1',
      tenantName: 'Jane Cooper',
      save: vi.fn(),
    } as never)

    const response = await PATCH(adminRequest({ status: 'vacant' }), { params: Promise.resolve({ id: 'unit-1' }) })

    expect(response.status).toBe(409)
  })

  it('allows moving to vacant when tenantId is explicitly cleared in the same request', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({
      id: 'unit-1',
      unitNumber: 'A-101',
      floor: '1',
      sizeSqft: 500,
      monthlyRent: 1200,
      status: 'occupied',
      tenantId: 'tenant-1',
      tenantName: 'Jane Cooper',
    } as never)
    vi.mocked(prisma.unit.update).mockResolvedValue({
      id: 'unit-1',
      unitNumber: 'A-101',
      floor: '1',
      sizeSqft: 500,
      monthlyRent: 1200,
      status: 'vacant',
      tenantId: null,
      tenantName: null,
    } as never)

    const response = await PATCH(adminRequest({ status: 'vacant', tenantId: null, tenantName: null }), {
      params: Promise.resolve({ id: 'unit-1' }),
    })

    expect(response.status).toBe(200)
    expect(prisma.unit.update).toHaveBeenCalledWith({
      where: { id: 'unit-1' },
      data: { status: 'vacant', tenantId: null, tenantName: null },
    })
  })

  it('allows unrelated field updates while a unit is occupied', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({
      id: 'unit-1',
      unitNumber: 'A-101',
      floor: '1',
      sizeSqft: 500,
      monthlyRent: 1200,
      status: 'occupied',
      tenantId: 'tenant-1',
      tenantName: 'Jane Cooper',
    } as never)
    vi.mocked(prisma.unit.update).mockResolvedValue({
      id: 'unit-1',
      unitNumber: 'A-101',
      floor: '1',
      sizeSqft: 500,
      monthlyRent: 1300,
      status: 'occupied',
      tenantId: 'tenant-1',
      tenantName: 'Jane Cooper',
    } as never)

    const response = await PATCH(adminRequest({ monthlyRent: 1300 }), { params: Promise.resolve({ id: 'unit-1' }) })

    expect(response.status).toBe(200)
  })
})

describe('DELETE /units/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.user.count).mockResolvedValue(0)
    vi.mocked(prisma.lease.count).mockResolvedValue(0)
    vi.mocked(prisma.rentCharge.count).mockResolvedValue(0)
    vi.mocked(prisma.payment.count).mockResolvedValue(0)
    vi.mocked(prisma.maintenanceRequest.count).mockResolvedValue(0)
  })

  it('refuses to delete an occupied unit', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ status: 'occupied', tenantId: 'tenant-1' } as never)
    const response = await DELETE(adminRequest(undefined, 'DELETE'), { params: Promise.resolve({ id: 'unit-1' }) })
    expect(response.status).toBe(409)
  })

  it('refuses to delete a vacant unit with historical references', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'vacant' } as never)
    vi.mocked(prisma.lease.count).mockResolvedValue(1)
    const response = await DELETE(adminRequest(undefined, 'DELETE'), { params: Promise.resolve({ id: 'unit-1' }) })
    expect(response.status).toBe(409)
  })

  it('deletes a vacant unit without tenant or historical references', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'vacant' } as never)
    vi.mocked(prisma.unit.deleteMany).mockResolvedValue({ count: 1 })
    const response = await DELETE(adminRequest(undefined, 'DELETE'), { params: Promise.resolve({ id: 'unit-1' }) })
    expect(response.status).toBe(200)
    expect(prisma.unit.deleteMany).toHaveBeenCalledWith({
      where: {
        id: 'unit-1',
        status: 'vacant',
        tenantId: null,
      },
    })
  })
})
