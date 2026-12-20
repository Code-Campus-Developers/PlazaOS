import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { DELETE } from '@/app/api/units/[id]/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    unit: { findUnique: vi.fn(), deleteMany: vi.fn() },
    user: { count: vi.fn() },
    lease: { count: vi.fn() },
    rentCharge: { count: vi.fn() },
    payment: { count: vi.fn() },
    maintenanceRequest: { count: vi.fn() },
  },
}))

function adminRequest(id = 'unit-1') {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest(`http://localhost/api/units/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } })
}

describe('DELETE /units/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.unit.deleteMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.user.count).mockResolvedValue(0)
    vi.mocked(prisma.lease.count).mockResolvedValue(0)
    vi.mocked(prisma.rentCharge.count).mockResolvedValue(0)
    vi.mocked(prisma.payment.count).mockResolvedValue(0)
    vi.mocked(prisma.maintenanceRequest.count).mockResolvedValue(0)
  })

  it('deletes an eligible vacant unit for admin', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'vacant', tenantId: null } as never)
    const res = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'unit-1' }) })
    expect(res.status).toBe(200)
    expect(prisma.unit.deleteMany).toHaveBeenCalledWith({
      where: { id: 'unit-1', status: 'vacant', tenantId: null },
    })
  })

  it('rejects unauthenticated', async () => {
    const req = new NextRequest('http://localhost/api/units/unit-1', { method: 'DELETE' })
    const res = await DELETE(req, { params: Promise.resolve({ id: 'unit-1' }) })
    expect(res.status).toBe(401)
  })

  it('rejects non-admin', async () => {
    const token = signToken({ sub: 'tenant-1', role: 'tenant' })
    const req = new NextRequest('http://localhost/api/units/unit-1', { method: 'DELETE', headers: { authorization: `Bearer ${token}` } })
    const res = await DELETE(req, { params: Promise.resolve({ id: 'unit-1' }) })
    expect(res.status).toBe(403)
  })

  it('returns 404 for missing unit', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue(null as never)
    const res = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'nope' }) })
    expect(res.status).toBe(404)
  })

  it('returns 409 for occupied unit', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'occupied', tenantId: 'tenant-1' } as never)
    const res = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'unit-1' }) })
    expect(res.status).toBe(409)
  })

  it('returns 409 when linked leases exist', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'vacant', tenantId: null } as never)
    vi.mocked(prisma.lease.count).mockResolvedValue(1)
    const res = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'unit-1' }) })
    expect(res.status).toBe(409)
  })

  it('handles database errors safely', async () => {
    vi.mocked(prisma.unit.findUnique).mockRejectedValue(new Error('db down') as never)
    const res = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'unit-1' }) })
    expect(res.status).toBeGreaterThanOrEqual(400)
  })
})
