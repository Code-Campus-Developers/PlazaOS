import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET, PATCH } from '@/app/api/tenant/profile/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn() },
    lease: { findFirst: vi.fn() },
  },
}))

function tenantRequest(method: string, body?: unknown, sub = 'tenant-1') {
  const token = signToken({ sub, role: 'tenant' })
  return new NextRequest('http://localhost/api/tenant/profile', {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
}

describe('GET /tenant/profile', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 404 when the user does not exist', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null as never)
    const response = await GET(tenantRequest('GET'), undefined as never)
    expect(response.status).toBe(404)
  })

  it('returns the profile merged with the most recent lease', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'tenant-1', name: 'Jane Cooper', email: 'jane@example.com', phone: '555', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.lease.findFirst).mockResolvedValue({ startDate: '2026-01-01', endDate: '2026-12-31', rentAmount: 1200 } as never)

    const response = await GET(tenantRequest('GET'), undefined as never)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json).toMatchObject({ name: 'Jane Cooper', leaseStart: '2026-01-01', leaseEnd: '2026-12-31', monthlyRent: 1200 })
  })

  it('rejects an admin-role token with 403', async () => {
    const token = signToken({ sub: 'admin-1', role: 'admin' })
    const response = await GET(
      new NextRequest('http://localhost/api/tenant/profile', { headers: { authorization: `Bearer ${token}` } }),
      undefined as never,
    )
    expect(response.status).toBe(403)
  })
})

describe('PATCH /tenant/profile', () => {
  beforeEach(() => vi.clearAllMocks())

  it('accepts an empty update body (all fields optional) and leaves values unchanged', async () => {
    const user = { id: 'tenant-1', name: 'Old Name', phone: '111', email: 'jane@example.com', unitNumber: 'A-101' }
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never)
    vi.mocked(prisma.user.update).mockResolvedValue(user as never)
    vi.mocked(prisma.lease.findFirst).mockResolvedValue(null)

    const response = await PATCH(tenantRequest('PATCH', {}), undefined as never)

    expect(response.status).toBe(200)
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 'tenant-1' }, data: {} })
  })

  it('rejects unknown extra fields (.strict())', async () => {
    const response = await PATCH(tenantRequest('PATCH', { name: 'Jane', role: 'admin' }), undefined as never)
    expect(response.status).toBe(400)
  })

  it('updates only own name/phone', async () => {
    const user = { id: 'tenant-1', name: 'Old Name', phone: '111', email: 'jane@example.com', unitNumber: 'A-101' }
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never)
    vi.mocked(prisma.user.update).mockResolvedValue({ ...user, name: 'Jane Cooper' } as never)
    vi.mocked(prisma.lease.findFirst).mockResolvedValue(null)

    const response = await PATCH(tenantRequest('PATCH', { name: 'Jane Cooper' }), undefined as never)

    expect(response.status).toBe(200)
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'tenant-1' },
      data: { name: 'Jane Cooper' },
    })
  })

  it('returns 404 when the user does not exist', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null as never)
    const response = await PATCH(tenantRequest('PATCH', { name: 'Jane' }), undefined as never)
    expect(response.status).toBe(404)
  })
})
