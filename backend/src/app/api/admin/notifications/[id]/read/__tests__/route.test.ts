import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/admin/notifications/[id]/read/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({ prisma: { notification: { updateMany: vi.fn() } } }))

function adminRequest(sub = 'admin-1') {
  const token = signToken({ sub, role: 'admin' })
  return new NextRequest('http://localhost/api/admin/notifications/notif-1/read', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
  })
}

describe('POST /admin/notifications/:id/read', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 404 when the notification does not exist or belong to this admin/broadcast', async () => {
    vi.mocked(prisma.notification.updateMany).mockResolvedValue({ count: 0 })
    const response = await POST(adminRequest(), { params: Promise.resolve({ id: 'notif-1' }) })
    expect(response.status).toBe(404)
  })

  it('scopes the lookup to audience:admin and (broadcast OR this admin)', async () => {
    vi.mocked(prisma.notification.updateMany).mockResolvedValue({ count: 0 })
    await POST(adminRequest('admin-1'), { params: Promise.resolve({ id: 'notif-1' }) })

    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: 'notif-1', audience: 'admin', OR: [{ recipientId: null }, { recipientId: 'admin-1' }] },
      data: { read: true },
    })
  })

  it('marks the notification read', async () => {
    vi.mocked(prisma.notification.updateMany).mockResolvedValue({ count: 1 })

    const response = await POST(adminRequest(), { params: Promise.resolve({ id: 'notif-1' }) })

    expect(response.status).toBe(200)
    expect(prisma.notification.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { read: true },
    }))
  })

  it('rejects a tenant-role token with 403', async () => {
    const token = signToken({ sub: 'tenant-1', role: 'tenant' })
    const request = new NextRequest('http://localhost/api/admin/notifications/notif-1/read', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    })
    const response = await POST(request, { params: Promise.resolve({ id: 'notif-1' }) })
    expect(response.status).toBe(403)
  })
})
