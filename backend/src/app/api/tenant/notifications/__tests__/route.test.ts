import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/tenant/notifications/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({ prisma: { notification: { findMany: vi.fn() } } }))

function tenantRequest(sub = 'tenant-1') {
  const token = signToken({ sub, role: 'tenant' })
  return new NextRequest('http://localhost/api/tenant/notifications', { headers: { authorization: `Bearer ${token}` } })
}

describe('GET /tenant/notifications', () => {
  beforeEach(() => vi.clearAllMocks())

  it('scopes strictly to this tenant (audience:tenant AND recipientId:self)', async () => {
    vi.mocked(prisma.notification.findMany).mockResolvedValue([])

    await GET(tenantRequest('tenant-1'), undefined as never)

    expect(prisma.notification.findMany).toHaveBeenCalledWith({
      where: { audience: 'tenant', recipientId: 'tenant-1' },
      orderBy: { date: 'desc' },
    })
  })

  it('returns the mapped notification list', async () => {
    vi.mocked(prisma.notification.findMany).mockResolvedValue([
      { id: 'notif-1', type: 'payment', title: 'Payment received', body: 'Body', date: '2026-08-01', read: false },
    ] as never)

    const response = await GET(tenantRequest(), undefined as never)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json).toEqual([{ id: 'notif-1', type: 'payment', title: 'Payment received', body: 'Body', date: '2026-08-01', read: false }])
  })

  it('rejects an admin-role token with 403', async () => {
    const token = signToken({ sub: 'admin-1', role: 'admin' })
    const response = await GET(
      new NextRequest('http://localhost/api/tenant/notifications', { headers: { authorization: `Bearer ${token}` } }),
      undefined as never,
    )
    expect(response.status).toBe(403)
  })
})
