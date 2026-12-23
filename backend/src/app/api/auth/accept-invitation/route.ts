import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hashPassword, hashResetToken, validateNewPassword } from '@/lib/password'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, OPTIONS as corsOptions } from '@/lib/route-handler'
import { rateLimit, clientIp } from '@/lib/rate-limit'
import { invalidateOutstandingInvitations } from '@/lib/account-invitation'

export { corsOptions as OPTIONS }

const acceptInvitationSchema = z
  .object({
    token: z.string().min(1),
    password: z.string().min(1),
  })
  .strict()

const INVALID_INVITATION_MESSAGE =
  'This invitation is invalid, has expired, or has already been used. Please ask your administrator to send a new one.'

/**
 * Public (unauthenticated) endpoint where a tenant redeems their invitation
 * and chooses their own password.
 *
 * The administrator never sees or handles the token or the password — the
 * token arrives by email and the password is chosen here, by the tenant.
 *
 * Redeeming the token and storing the password happen in a single PostgreSQL
 * transaction: either the token is consumed *and* the password is stored, or
 * neither happens. Without this, a failure after the token was claimed would
 * leave the tenant locked out with a spent invitation.
 */
export const POST = withErrorHandling(async (request: NextRequest) => {
  const body = await request.json().catch(() => null)
  const parsed = acceptInvitationSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('Invalid request', 400)
  const passwordError = validateNewPassword(parsed.data.password)
  if (passwordError) throw new ApiError(passwordError, 400)

  // Bound both how fast one source IP can try tokens and how fast a single
  // token can be brute-forced.
  rateLimit(`accept-invitation:ip:${clientIp(request)}`, 10, 15 * 60_000)
  rateLimit(`accept-invitation:token:${hashResetToken(parsed.data.token)}`, 10, 15 * 60_000)

  const tokenHash = hashResetToken(parsed.data.token)

  // Cheap pre-check so a bcrypt hash is never spent on an invalid token.
  // The authoritative, race-free claim happens inside the transaction below.
  const pending = await prisma.accountInvitation.findFirst({
    where: { tokenHash, used: false, expiresAt: { gt: new Date() } },
    select: { id: true },
  })
  if (!pending) throw new ApiError(INVALID_INVITATION_MESSAGE, 400)

  // Hash the password before opening the transaction: bcrypt is deliberately
  // slow, and a long-running transaction holds locks and a connection slot.
  const passwordHash = await hashPassword(parsed.data.password)

  await prisma.$transaction(async (tx) => {
    // Atomically claim the token. The expiry and unused checks ensure only
    // one concurrent request can redeem it.
    const claim = await tx.accountInvitation.updateMany({
      where: { tokenHash, used: false, expiresAt: { gt: new Date() } },
      data: { used: true },
    })
    if (claim.count !== 1) throw new ApiError(INVALID_INVITATION_MESSAGE, 400)

    const invitation = await tx.accountInvitation.findUnique({ where: { tokenHash } })
    const user = invitation ? await tx.user.findUnique({ where: { id: invitation.userId } }) : null
    if (!user || user.role !== 'tenant') throw new ApiError(INVALID_INVITATION_MESSAGE, 400)
    if (user.status !== 'active') {
      throw new ApiError('This account is not active. Please contact your administrator.', 403)
    }
    if (user.accountStatus !== 'pending') throw new ApiError(INVALID_INVITATION_MESSAGE, 400)

    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash, accountStatus: 'active', mustChangePassword: false },
    })

    await invalidateOutstandingInvitations(user.id, tx)
  })

  // The tenant signs in normally from here on.
  return NextResponse.json({ success: true })
})
