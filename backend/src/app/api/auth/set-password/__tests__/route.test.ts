import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/auth/set-password/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'
import { rateLimit } from '@/lib/rate-limit'
import { invalidateOutstandingInvitations } from '@/lib/account-invitation'

vi.mock('@/lib/db', () => ({ dbConnect: vi.fn() }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn() },
    accountInvitation: { updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))
vi.mock('@/lib/password', () => ({
  hashPassword: vi.fn(async () => 'hashed-new-password'),
  validateNewPassword: vi.fn(() => null),
}))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: vi.fn() }))
vi.mock('@/lib/account-invitation', () => ({ invalidateOutstandingInvitations: vi.fn() }))

function tenantRequest(body: unknown, headers: Record<string, string> = {}) {
  const token = signToken({ sub: 'tenant-1', role: 'tenant' })
  return new NextRequest('http://localhost/api/auth/set-password', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

describe('POST /auth/set-password', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: any) =>
      callback({ user: { update: prisma.user.update }, accountInvitation: { updateMany: prisma.accountInvitation.updateMany } }),
    )
  })

  it('rejects when there is no auth token', async () => {
    const response = await POST(
      new NextRequest('http://localhost/api/auth/set-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ newPassword: 'longenoughpassword' }),
      }),
      undefined as never,
    )
    expect(response.status).toBe(401)
  })

  it('rejects a password shorter than 8 characters', async () => {
    const response = await POST(tenantRequest({ newPassword: 'short' }), undefined as never)
    expect(response.status).toBe(400)
  })

  it('hashes and stores the new password, clearing mustChangePassword', async () => {
    const user = { id: 'tenant-1', passwordHash: 'old-hash', mustChangePassword: true }
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never)

    const response = await POST(tenantRequest({ newPassword: 'longenoughpassword' }), undefined as never)

    expect(response.status).toBe(200)
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'tenant-1' },
      data: { passwordHash: 'hashed-new-password', mustChangePassword: false, accountStatus: 'active' },
    })
  })

  it('activates the account and invalidates any outstanding invitation', async () => {
    const user = {
      id: 'tenant-1',
      passwordHash: 'old-hash',
      mustChangePassword: true,
      accountStatus: 'pending',
    }
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never)

    await POST(tenantRequest({ newPassword: 'longenoughpassword' }), undefined as never)

    // The account has a password of the user's own choosing now, so it is no
    // longer awaiting setup.
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'tenant-1' },
      data: expect.objectContaining({ accountStatus: 'active' }),
    }))
    // A still-live invitation link must not be able to overwrite this password.
    expect(invalidateOutstandingInvitations).toHaveBeenCalledWith('tenant-1')
  })

  it('is rate-limited per authenticated user id', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'tenant-1' } as never)

    await POST(tenantRequest({ newPassword: 'longenoughpassword' }), undefined as never)

    expect(rateLimit).toHaveBeenCalledWith('set-password:tenant-1', 5, 15 * 60_000)
  })
})
