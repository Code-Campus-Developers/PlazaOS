import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GET } from '@/app/api/health/route'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: { $queryRaw: vi.fn() },
}))

describe('GET /api/health', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 200/ok when the database is connected', async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ '?column?': 1 }] as never)

    const response = await GET()
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json).toEqual({ status: 'ok', db: 'connected' })
  })

  it('returns 503/degraded when the database is not connected', async () => {
    vi.mocked(prisma.$queryRaw).mockRejectedValue(new Error('database unavailable'))

    const response = await GET()
    const json = await response.json()

    expect(response.status).toBe(503)
    expect(json).toEqual({ status: 'degraded', db: 'disconnected' })
  })

  it('returns 503/degraded when dbConnect throws', async () => {
    vi.mocked(prisma.$queryRaw).mockRejectedValue(new Error('connection refused'))

    const response = await GET()
    const json = await response.json()

    expect(response.status).toBe(503)
    expect(json).toEqual({ status: 'degraded', db: 'disconnected' })
  })
})
