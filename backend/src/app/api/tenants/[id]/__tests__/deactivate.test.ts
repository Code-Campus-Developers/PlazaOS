import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { PATCH } from '@/app/api/tenants/[id]/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findFirst: vi.fn(), update: vi.fn() },
    lease: { findFirst: vi.fn() },
    rentCharge: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))

function adminRequest() {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest('http://localhost/api/tenants/tenant-1', {
    method: 'PATCH',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'inactive' }),
  })
}

describe('PATCH /tenants/:id deactivation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.rentCharge.findMany).mockResolvedValue([])
    vi.mocked(prisma.lease.findFirst).mockResolvedValue(null)
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: any) =>
      callback({ user: { update: prisma.user.update }, lease: { update: prisma.lease.update } }),
    )
  })

  it('marks a tenant inactive while preserving their account', async () => {
    const user = { id: 'tenant-1', role: 'tenant', status: 'active' }
    vi.mocked(prisma.user.findFirst).mockResolvedValue(user as never)
    vi.mocked(prisma.user.update).mockResolvedValue({ ...user, status: 'inactive' } as never)
    const response = await PATCH(adminRequest(), { params: Promise.resolve({ id: 'tenant-1' }) })
    expect(response.status).toBe(200)
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'tenant-1' },
      data: { status: 'inactive' },
    })
  })
})
