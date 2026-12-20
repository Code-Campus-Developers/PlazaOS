import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/admin/notifications/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({ prisma: { notification: { findMany: vi.fn() } } }))

function adminRequest(sub = 'admin-1') {
  const token = signToken({ sub, role: 'admin' })
  return new NextRequest('http://localhost/api/admin/notifications', { headers: { authorization: `Bearer ${token}` } })
}

describe('GET /admin/notifications', () => {
  beforeEach(() => vi.clearAllMocks())

  it('scopes the query to audience:admin and (broadcast OR this admin)', async () => {
    vi.mocked(prisma.notification.findMany).mockResolvedValue([])

    await GET(adminRequest('admin-1'), undefined as never)

    expect(prisma.notification.findMany).toHaveBeenCalledWith({
      where: { audience: 'admin', OR: [{ recipientId: null }, { recipientId: 'admin-1' }] },
      orderBy: { date: 'desc' },
    })
  })

  it('returns the mapped notification list', async () => {
    vi.mocked(prisma.notification.findMany).mockResolvedValue([
      {
        id: 'notif-1',
        type: 'payment',
        title: 'Payment received',
        body: 'Body',
        date: '2026-08-01',
        read: false,
        audience: 'admin',
        recipientId: null,
        createdAt: new Date('2026-08-01T00:00:00Z'),
        updatedAt: new Date('2026-08-01T00:00:00Z'),
      },
    ])

    const response = await GET(adminRequest(), undefined as never)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json).toEqual([{ id: 'notif-1', type: 'payment', title: 'Payment received', body: 'Body', date: '2026-08-01', read: false }])
  })

  it('rejects a tenant-role token with 403', async () => {
    const token = signToken({ sub: 'tenant-1', role: 'tenant' })
    const response = await GET(
      new NextRequest('http://localhost/api/admin/notifications', { headers: { authorization: `Bearer ${token}` } }),
      undefined as never,
    )
    expect(response.status).toBe(403)
  })
})
