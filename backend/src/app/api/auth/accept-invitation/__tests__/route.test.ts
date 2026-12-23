import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/auth/accept-invitation/route'
import { prisma } from '@/lib/prisma'
import { hashPassword, hashResetToken } from '@/lib/password'

vi.mock('@/lib/db', () => ({ dbConnect: vi.fn() }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn() },
    accountInvitation: { findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))
vi.mock('@/lib/password', () => ({
  hashPassword: vi.fn(),
  hashResetToken: vi.fn(),
  verifyPassword: vi.fn(),
  validateNewPassword: vi.fn(() => null),
}))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: vi.fn(), clientIp: vi.fn(() => '203.0.113.9') }))

function acceptRequest(body: unknown) {
  return new NextRequest('http://localhost/api/auth/accept-invitation', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const RAW_TOKEN = 'raw-invitation-token'
const TOKEN_HASH = 'sha256-of-invitation-token'

function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-1',
    email: 'jane@example.com',
    name: 'Jane Cooper',
    role: 'tenant',
    status: 'active',
    accountStatus: 'pending',
    mustChangePassword: true,
    passwordHash: undefined,
    ...overrides,
  }
}

function makeInvitation(overrides: Record<string, unknown> = {}) {
  return {
    id: 'invitation-1',
    userId: 'user-1',
    tokenHash: TOKEN_HASH,
    expiresAt: new Date(Date.now() + 60_000),
    used: false,
    ...overrides,
  }
}

describe('POST /auth/accept-invitation', () => {
  let rolledBack: boolean

  beforeEach(() => {
    vi.resetAllMocks()
    rolledBack = false
    const tx = {
      user: { findUnique: prisma.user.findUnique, update: prisma.user.update },
      accountInvitation: {
        findUnique: prisma.accountInvitation.findUnique,
        updateMany: prisma.accountInvitation.updateMany,
      },
    }
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: any) => {
        try {
          return await callback(tx)
        } catch (err) {
          rolledBack = true
          throw err
        }
    })
    vi.mocked(hashResetToken).mockReturnValue(TOKEN_HASH)
    vi.mocked(hashPassword).mockResolvedValue('new-password-hash' as never)
  })

  function mockUserLookup(user: unknown) {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(user as never)
  }

  /** The cheap pre-check lookup the route runs before hashing the password. */
  function mockPendingLookup(found: unknown) {
    vi.mocked(prisma.accountInvitation.findFirst).mockResolvedValue(found as never)
  }

  function mockValidInvitation(user = makeUser(), invitation = makeInvitation()) {
    mockPendingLookup({ id: 'invitation-1' })
    vi.mocked(prisma.accountInvitation.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.accountInvitation.findUnique).mockResolvedValue(invitation as never)
    mockUserLookup(user)
    return { user, invitation }
  }

  it('accepts a valid invitation and stores the chosen password', async () => {
    const { user } = mockValidInvitation()

    const response = await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'MyNewPassword123' }),
      undefined as never,
    )
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json.success).toBe(true)
    expect(hashResetToken).toHaveBeenCalledWith(RAW_TOKEN)
    expect(hashPassword).toHaveBeenCalledWith('MyNewPassword123')
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: user.id },
      data: { passwordHash: 'new-password-hash', accountStatus: 'active', mustChangePassword: false },
    })
  })

  it('invalidates every other outstanding invitation for the account', async () => {
    // The account is set up now, so no second link may stay live — a second
    // outstanding invitation is a second way to take the account over.
    mockValidInvitation()

    await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'MyNewPassword123' }),
      undefined as never,
    )

    expect(prisma.accountInvitation.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', used: false },
      data: { used: true },
    })
  })

  it('claims the token and stores the password inside a single transaction', async () => {
    mockValidInvitation()

    await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'MyNewPassword123' }),
      undefined as never,
    )

    expect(prisma.accountInvitation.updateMany).toHaveBeenCalledWith({
      where: {
        tokenHash: TOKEN_HASH,
        used: false,
        expiresAt: { $gt: expect.any(Date) },
      },
      data: { used: true },
    })
    expect(prisma.$transaction).toHaveBeenCalledOnce()
    expect(rolledBack).toBe(false)
  })

  it('rejects an unknown or already-used token', async () => {
    mockPendingLookup(null)

    const response = await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'MyNewPassword123' }),
      undefined as never,
    )

    expect(response.status).toBe(400)
    expect((await response.json()).message).toContain('invalid')
    expect(prisma.user.findUnique).not.toHaveBeenCalled()
    expect(hashPassword).not.toHaveBeenCalled()
  })

  it('rejects an expired token', async () => {
    mockPendingLookup(null)

    const response = await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'MyNewPassword123' }),
      undefined as never,
    )

    // The expiry check lives in the query filter, so an expired token simply
    // never matches and the request is rejected like any invalid token.
    expect(response.status).toBe(400)
    expect(prisma.accountInvitation.findFirst).toHaveBeenCalledWith({
      where: { tokenHash: TOKEN_HASH, used: false, expiresAt: { gt: expect.any(Date) } },
      select: { id: true },
    })
  })

  it('rejects an invitation for an account that is no longer pending', async () => {
    const user = makeUser({ accountStatus: 'active' })
    mockValidInvitation(user)

    const response = await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'MyNewPassword123' }),
      undefined as never,
    )

    expect(response.status).toBe(400)
    expect(prisma.user.update).not.toHaveBeenCalled()
    expect(user.passwordHash).toBeUndefined()
  })

  it('rejects an invitation when the account is inactive', async () => {
    mockValidInvitation(makeUser({ status: 'inactive' }))

    const response = await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'MyNewPassword123' }),
      undefined as never,
    )

    expect(response.status).toBe(403)
  })

  it('rejects an invitation whose user does not exist', async () => {
    mockPendingLookup({ id: 'invitation-1' })
    vi.mocked(prisma.accountInvitation.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.accountInvitation.findUnique).mockResolvedValue(makeInvitation() as never)
    mockUserLookup(null)

    const response = await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'MyNewPassword123' }),
      undefined as never,
    )

    expect(response.status).toBe(400)
  })

  it('rejects an invitation issued for a non-tenant account', async () => {
    mockValidInvitation(makeUser({ role: 'admin' }))

    const response = await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'MyNewPassword123' }),
      undefined as never,
    )

    expect(response.status).toBe(400)
  })

  it('rolls the token claim back when saving the user fails', async () => {
    const user = makeUser()
    mockValidInvitation(user)
    vi.mocked(prisma.user.update).mockRejectedValue(new Error('write failed'))

    const response = await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'MyNewPassword123' }),
      undefined as never,
    )

    expect(response.status).toBe(500)
    // The token must not stay spent when the password was never stored.
    expect(rolledBack).toBe(true)
  })

  it('rejects a password shorter than eight characters', async () => {
    const response = await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'short' }),
      undefined as never,
    )

    expect(response.status).toBe(400)
    expect(prisma.accountInvitation.updateMany).not.toHaveBeenCalled()
  })

  it('rejects a missing token', async () => {
    const response = await POST(acceptRequest({ password: 'MyNewPassword123' }), undefined as never)
    expect(response.status).toBe(400)
  })

  it('rejects a missing password', async () => {
    const response = await POST(acceptRequest({ token: RAW_TOKEN }), undefined as never)
    expect(response.status).toBe(400)
  })

  it('rejects unexpected request fields', async () => {
    const response = await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'MyNewPassword123', role: 'admin' }),
      undefined as never,
    )

    expect(response.status).toBe(400)
  })

  it('never echoes the token back to the client', async () => {
    mockValidInvitation()

    const response = await POST(
      acceptRequest({ token: RAW_TOKEN, password: 'MyNewPassword123' }),
      undefined as never,
    )
    const body = await response.text()

    expect(body).not.toContain(RAW_TOKEN)
    expect(body).not.toContain(TOKEN_HASH)
  })
})
