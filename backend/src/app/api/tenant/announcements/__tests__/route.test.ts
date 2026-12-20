import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/tenant/announcements/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: { announcement: { findMany: vi.fn(), count: vi.fn() } },
}))

function tenantRequest(sub = 'tenant-1') {
  const token = signToken({ sub, role: 'tenant' })
  return new NextRequest('http://localhost/api/tenant/announcements', { headers: { authorization: `Bearer ${token}` } })
}

describe('GET /tenant/announcements', () => {
  beforeEach(() => vi.clearAllMocks())

  it('filters to audience:all OR (selected AND this tenant included)', async () => {
    vi.mocked(prisma.announcement.findMany).mockResolvedValue([])
    vi.mocked(prisma.announcement.count).mockResolvedValue(0)

    await GET(tenantRequest('tenant-1'), undefined as never)

    expect(prisma.announcement.findMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { audience: 'all' },
          { audience: 'selected', audienceTenants: { some: { tenantId: 'tenant-1' } } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      skip: 0,
      take: 10,
    })
  })

  it('returns the mapped, paginated announcement list', async () => {
    const doc = { id: 'ann-1', title: 'Notice', body: 'Body', important: true, createdAt: new Date('2026-08-01') }
    vi.mocked(prisma.announcement.findMany).mockResolvedValue([doc] as never)
    vi.mocked(prisma.announcement.count).mockResolvedValue(1)

    const response = await GET(tenantRequest(), undefined as never)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json.data[0]).toMatchObject({ id: 'ann-1', title: 'Notice', important: true })
  })

  it('rejects an admin-role token with 403', async () => {
    const token = signToken({ sub: 'admin-1', role: 'admin' })
    const response = await GET(
      new NextRequest('http://localhost/api/tenant/announcements', { headers: { authorization: `Bearer ${token}` } }),
      undefined as never,
    )
    expect(response.status).toBe(403)
  })
})
