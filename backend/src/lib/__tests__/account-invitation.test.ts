import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  buildInvitationUrl,
  deliverInvitationEmail,
  invalidateOutstandingInvitations,
  issueAccountInvitation,
} from '@/lib/account-invitation'
import { sendEmailWithStatus } from '@/lib/email'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    accountInvitation: { updateMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  },
}))
vi.mock('@/lib/email', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/email')>()
  return { ...actual, sendEmailWithStatus: vi.fn() }
})

describe('buildInvitationUrl', () => {
  it('points at the account-setup page with the token as a query parameter', () => {
    process.env.FRONTEND_URL = 'https://app.plazaos.ng'
    expect(buildInvitationUrl('abc123')).toBe('https://app.plazaos.ng/tenant/account-setup?token=abc123')
  })

  it('encodes the token so it cannot break out of the query string', () => {
    process.env.FRONTEND_URL = 'https://app.plazaos.ng'
    expect(buildInvitationUrl('a b&c=d')).toBe('https://app.plazaos.ng/tenant/account-setup?token=a%20b%26c%3Dd')
  })
})

describe('issueAccountInvitation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.accountInvitation.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.accountInvitation.create).mockResolvedValue({ id: 'invitation-1' } as never)
  })

  it('marks the previous invitations used before creating the new one', async () => {
    await issueAccountInvitation('user-1', 'admin-1')

    expect(prisma.accountInvitation.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', used: false },
      data: { used: true },
    })
    expect(prisma.accountInvitation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'user-1', used: false, invitedBy: 'admin-1' }),
    })
  })

  it('never returns or stores the raw token', async () => {
    const invitation = await issueAccountInvitation('user-1', 'admin-1')

    expect(invitation.rawToken).toMatch(/^[0-9a-f]{64}$/)
    const createArg = vi.mocked(prisma.accountInvitation.create).mock.calls[0][0]
    expect(createArg.data.tokenHash).not.toBe(invitation.rawToken)
    expect(createArg.data.tokenHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('passes the session through so the supersede and the create commit together', async () => {
    const tx = {
      accountInvitation: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        create: vi.fn().mockResolvedValue({ id: 'invitation-1' }),
      },
    }
    await issueAccountInvitation('user-1', 'admin-1', tx as unknown as Prisma.TransactionClient)

    expect(tx.accountInvitation.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', used: false },
      data: { used: true },
    })
    expect(tx.accountInvitation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'user-1', used: false }),
    })
  })
})

describe('invalidateOutstandingInvitations', () => {
  beforeEach(() => vi.clearAllMocks())

  it('marks every outstanding invitation for the user as used', async () => {
    await invalidateOutstandingInvitations('user-1')

    expect(prisma.accountInvitation.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', used: false },
      data: { used: true },
    })
  })
})

describe('deliverInvitationEmail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sendEmailWithStatus).mockResolvedValue({ status: 'sent' })
    process.env.FRONTEND_URL = 'https://app.plazaos.ng'
  })

  it('escapes an administrator-supplied name so it cannot inject markup', async () => {
    await deliverInvitationEmail({
      to: 'jane@example.com',
      name: '<script>alert(1)</script>',
      rawToken: 'token-1',
    })

    const html = vi.mocked(sendEmailWithStatus).mock.calls[0][0].html
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
  })

  it('sends the setup link to the tenant', async () => {
    await deliverInvitationEmail({ to: 'jane@example.com', name: 'Jane Cooper', rawToken: 'token-1' })

    expect(sendEmailWithStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'jane@example.com',
        html: expect.stringContaining('https://app.plazaos.ng/tenant/account-setup?token=token-1'),
      }),
    )
  })

  it('reports the delivery outcome instead of swallowing it', async () => {
    vi.mocked(sendEmailWithStatus).mockResolvedValue({ status: 'not_configured' })

    const result = await deliverInvitationEmail({ to: 'jane@example.com', name: 'Jane Cooper', rawToken: 'token-1' })

    expect(result).toEqual({ status: 'not_configured' })
  })
})
