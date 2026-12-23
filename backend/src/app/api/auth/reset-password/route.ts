import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hashPassword, hashResetToken, validateNewPassword } from '@/lib/password'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, OPTIONS as corsOptions } from '@/lib/route-handler'
import { rateLimit, clientIp } from '@/lib/rate-limit'
import { invalidateOutstandingInvitations } from '@/lib/account-invitation'

export { corsOptions as OPTIONS }

const resetPasswordSchema = z
  .object({
    token: z.string().min(1),
    newPassword: z.string().min(1),
  })
  .strict()

/**
 * Redeems a password-reset token and sets a new password.
 *
 * Claiming the token and storing the password happen in one PostgreSQL
 * transaction, so a failure after the token is claimed (user lookup, hashing,
 * or the save itself) rolls the claim back. Without that, a transient
 * failure would leave the token consumed and the password unchanged — the
 * user locked out of their own account with a spent reset link.
 */
export const POST = withErrorHandling(async (request: NextRequest) => {
  const body = await request.json().catch(() => null)
  const parsed = resetPasswordSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('Invalid request', 400)
  const passwordError = validateNewPassword(parsed.data.newPassword)
  if (passwordError) throw new ApiError(passwordError, 400)

  const { token: rawToken, newPassword } = parsed.data

  // This is an unauthenticated endpoint that hits the database and runs
  // bcrypt, so it is metered per source IP and per submitted token.
  rateLimit(`reset-password:ip:${clientIp(request)}`, 10, 15 * 60_000)

  // Hash the submitted token with SHA-256 so it can be looked up directly.
  const tokenHash = hashResetToken(rawToken)
  rateLimit(`reset-password:token:${tokenHash}`, 10, 15 * 60_000)

  // Cheap pre-check so a bcrypt hash is never spent on an invalid token.
  // The authoritative, race-free claim happens inside the transaction below.
  const pending = await prisma.passwordResetToken.findFirst({
    where: { tokenHash, used: false, expiresAt: { gt: new Date() } },
    select: { id: true },
  })
  if (!pending) {
    throw new ApiError('This link is invalid or has expired. Please request a new password reset.', 400)
  }

  // Hash the new password before opening the transaction so the transaction
  // stays short (bcrypt is intentionally slow).
  const passwordHash = await hashPassword(newPassword)

  await prisma.$transaction(async (tx) => {
      // Find a token that is still valid (not expired, not used) and atomically
      // mark it as used in a single operation. This prevents concurrent requests
      // from reusing the same token. The TTL index on expiresAt handles cleanup
      // asynchronously, so we explicitly check expiresAt here as well.
    const claim = await tx.passwordResetToken.updateMany({
      where: { tokenHash, expiresAt: { gt: new Date() }, used: false },
      data: { used: true },
    })
    if (claim.count !== 1) {
        throw new ApiError('This link is invalid or has expired. Please request a new password reset.', 400)
    }
    const validToken = await tx.passwordResetToken.findUnique({ where: { tokenHash } })
    if (!validToken) throw new ApiError('This link is invalid or has expired. Please request a new password reset.', 400)

    const user = await tx.user.findUnique({ where: { id: validToken.userId } })
    if (!user) {
        throw new ApiError('This link is invalid or has expired. Please request a new password reset.', 400)
    }

    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash, mustChangePassword: false, accountStatus: 'active' },
    })

    await invalidateOutstandingInvitations(user.id, tx)
  })

  return NextResponse.json({ success: true })
})
