import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { DELETE } from '@/app/api/maintenance/[id]/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: { maintenanceRequest: { findUnique: vi.fn(), deleteMany: vi.fn() } },
}))

function adminRequest() {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest('http://localhost/api/maintenance/request-1', {
    method: 'DELETE',
    headers: { authorization: `Bearer ${token}` },
  })
}

describe('DELETE /maintenance/:id', () => {
  beforeEach(() => vi.clearAllMocks())

  it('deletes mistaken open requests', async () => {
    vi.mocked(prisma.maintenanceRequest.findUnique).mockResolvedValue({
      status: 'open',
      tenantId: 'tenant-1',
      createdAt: new Date('2026-11-01'),
      images: [],
    } as never)
    vi.mocked(prisma.maintenanceRequest.deleteMany).mockResolvedValue({ count: 1 })
    const response = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'request-1' }) })
    expect(response.status).toBe(200)
    expect(prisma.maintenanceRequest.deleteMany).toHaveBeenCalledWith({
      where: { id: 'request-1', status: 'open' },
    })
  })

  it('preserves in-progress requests', async () => {
    vi.mocked(prisma.maintenanceRequest.findUnique).mockResolvedValue({ status: 'in_progress' } as never)
    const response = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'request-1' }) })
    expect(response.status).toBe(409)
  })
})
