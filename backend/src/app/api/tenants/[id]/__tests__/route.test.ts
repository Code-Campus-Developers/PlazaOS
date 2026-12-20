import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { PATCH } from '@/app/api/tenants/[id]/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findFirst: vi.fn(), update: vi.fn() },
    lease: { findFirst: vi.fn(), update: vi.fn() },
    rentCharge: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))

function adminRequest(body: unknown) {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest('http://localhost/api/tenants/tenant-1', {
    method: 'PATCH',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('PATCH /tenants/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.rentCharge.findMany).mockResolvedValue([])
    const tx = { user: { update: prisma.user.update }, lease: { update: prisma.lease.update } }
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: any) => callback(tx))
  })

  // `rentStatus` must only ever change as a side effect of a real settled
  // Payment (see POST /payments) — never a raw admin field edit. This is an
  // intentional deviation from BACKEND_BUILD_PLAN.md §3.2's original table.
  it('rejects a request body containing rentStatus (unknown key under .strict())', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: 'tenant-1', role: 'tenant' } as never)

    const response = await PATCH(adminRequest({ rentStatus: 'paid' }), { params: Promise.resolve({ id: 'tenant-1' }) })

    expect(response.status).toBe(400)
  })

  it('updates the active lease when leaseEnd/monthlyRent are provided', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: 'tenant-1', role: 'tenant' } as never)
    vi.mocked(prisma.lease.findFirst).mockResolvedValue({ id: 'lease-1', tenantId: 'tenant-1', endDate: '2027-07-31', rentAmount: 1200 } as never)
    vi.mocked(prisma.lease.update).mockResolvedValue({ id: 'lease-1', tenantId: 'tenant-1', endDate: '2028-01-31', rentAmount: 1500 } as never)

    const response = await PATCH(adminRequest({ leaseEnd: '2028-01-31', monthlyRent: 1500 }), {
      params: Promise.resolve({ id: 'tenant-1' }),
    })

    expect(response.status).toBe(200)
    expect(prisma.lease.update).toHaveBeenCalledWith({
      where: { id: 'lease-1' },
      data: { endDate: '2028-01-31', rentAmount: 1500 },
    })
  })

  it('409s when updating lease fields for a tenant with no active lease', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: 'tenant-1', role: 'tenant' } as never)
    vi.mocked(prisma.lease.findFirst).mockResolvedValue(null)

    const response = await PATCH(adminRequest({ monthlyRent: 1500 }), { params: Promise.resolve({ id: 'tenant-1' }) })

    expect(response.status).toBe(409)
  })

  it('refuses to mark a password-less tenant active', async () => {
    // An account with no password can never sign in (login rejects accounts
    // without a passwordHash) and its invitation can never be redeemed (that
    // requires accountStatus 'pending'), so this would strand the tenant
    // with no way back in.
    const user = { id: 'tenant-1', role: 'tenant', accountStatus: 'pending', passwordHash: undefined }
    vi.mocked(prisma.user.findFirst).mockResolvedValue(user as never)
    vi.mocked(prisma.lease.findFirst).mockResolvedValue(null)

    const response = await PATCH(adminRequest({ accountStatus: 'active' }), { params: Promise.resolve({ id: 'tenant-1' }) })

    expect(response.status).toBe(409)
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it('allows the account status to be changed once the tenant has a password', async () => {
    const user = { id: 'tenant-1', role: 'tenant', accountStatus: 'active', passwordHash: 'hash' }
    vi.mocked(prisma.user.findFirst).mockResolvedValue(user as never)
    vi.mocked(prisma.lease.findFirst).mockResolvedValue(null)
    vi.mocked(prisma.user.update).mockResolvedValue({ ...user, accountStatus: 'temporary' } as never)

    const response = await PATCH(adminRequest({ accountStatus: 'temporary' }), { params: Promise.resolve({ id: 'tenant-1' }) })

    expect(response.status).toBe(200)
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'tenant-1' },
      data: { accountStatus: 'temporary' },
    })
  })

  it('deactivates a tenant without deleting their linked account or history', async () => {
    const user = { id: 'tenant-1', role: 'tenant', status: 'active', passwordHash: 'hash' }
    vi.mocked(prisma.user.findFirst).mockResolvedValue(user as never)
    vi.mocked(prisma.lease.findFirst).mockResolvedValue(null)
    vi.mocked(prisma.user.update).mockResolvedValue({ ...user, status: 'inactive' } as never)

    const response = await PATCH(adminRequest({ status: 'inactive' }), { params: Promise.resolve({ id: 'tenant-1' }) })

    expect(response.status).toBe(200)
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'tenant-1' },
      data: { status: 'inactive' },
    })
  })
})
