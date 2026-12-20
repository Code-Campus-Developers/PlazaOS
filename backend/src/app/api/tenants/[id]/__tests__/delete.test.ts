import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { DELETE } from '@/app/api/tenants/[id]/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findFirst: vi.fn(), delete: vi.fn() },
    lease: { count: vi.fn() },
    rentCharge: { count: vi.fn() },
    payment: { count: vi.fn() },
    maintenanceRequest: { count: vi.fn() },
  },
}))

function adminRequest(id = 'tenant-1') {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest(`http://localhost/api/tenants/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } })
}

function tenantRequest(id = 'tenant-1') {
  const token = signToken({ sub: 'tenant-1', role: 'tenant' })
  return new NextRequest(`http://localhost/api/tenants/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } })
}

describe('DELETE /tenants/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.lease.count).mockResolvedValue(0)
    vi.mocked(prisma.rentCharge.count).mockResolvedValue(0)
    vi.mocked(prisma.payment.count).mockResolvedValue(0)
    vi.mocked(prisma.maintenanceRequest.count).mockResolvedValue(0)
    vi.mocked(prisma.user.delete).mockResolvedValue({ id: 'tenant-1' } as never)
  })

  it('deletes an eligible tenant for admin', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: 'tenant-1', role: 'tenant' } as never)
    const res = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'tenant-1' }) })
    expect(res.status).toBe(200)
  })

  it('rejects unauthenticated', async () => {
    const req = new NextRequest('http://localhost/api/tenants/tenant-1', { method: 'DELETE' })
    const res = await DELETE(req, { params: Promise.resolve({ id: 'tenant-1' }) })
    expect(res.status).toBe(401)
  })

  it('rejects non-admin', async () => {
    const res = await DELETE(tenantRequest(), { params: Promise.resolve({ id: 'tenant-1' }) })
    expect(res.status).toBe(403)
  })

  it('returns 404 for missing tenant', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue(null as never)
    const res = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'nope' }) })
    expect(res.status).toBe(404)
  })

  it('returns 409 when linked leases exist', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: 'tenant-1', role: 'tenant' } as never)
    vi.mocked(prisma.lease.count).mockResolvedValue(1)
    const res = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'tenant-1' }) })
    expect(res.status).toBe(409)
  })

  it('returns 409 when linked rent charges exist', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: 'tenant-1', role: 'tenant' } as never)
    vi.mocked(prisma.rentCharge.count).mockResolvedValue(1)
    const res = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'tenant-1' }) })
    expect(res.status).toBe(409)
  })

  it('returns 409 when linked payments exist', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: 'tenant-1', role: 'tenant' } as never)
    vi.mocked(prisma.payment.count).mockResolvedValue(1)
    const res = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'tenant-1' }) })
    expect(res.status).toBe(409)
  })

  it('returns 409 when linked maintenance exists', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: 'tenant-1', role: 'tenant' } as never)
    vi.mocked(prisma.maintenanceRequest.count).mockResolvedValue(1)
    const res = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'tenant-1' }) })
    expect(res.status).toBe(409)
  })

  it('handles database errors safely', async () => {
    vi.mocked(prisma.user.findFirst).mockRejectedValue(new Error('db down') as never)
    const res = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'tenant-1' }) })
    expect(res.status).toBeGreaterThanOrEqual(400)
  })
})
