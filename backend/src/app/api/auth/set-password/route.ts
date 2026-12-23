import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { hashPassword, validateNewPassword } from '@/lib/password'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireAuth, OPTIONS as corsOptions } from '@/lib/route-handler'
import { rateLimit } from '@/lib/rate-limit'
import { invalidateOutstandingInvitations } from '@/lib/account-invitation'

export { corsOptions as OPTIONS }

const setPasswordSchema = z
  .object({
    newPassword: z.string().min(1),
  })
  .strict()

// Requires a valid token but not a specific role — an admin or a tenant with
// mustChangePassword: true both call this on first login.
export const POST = withErrorHandling(async (request: NextRequest) => {
  const auth = requireAuth(request)
  rateLimit(`set-password:${auth.sub}`, 5, 15 * 60_000)
  const body = await request.json().catch(() => null)
  const parsed = setPasswordSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('Invalid request', 400)
  const passwordError = validateNewPassword(parsed.data.newPassword)
  if (passwordError) throw new ApiError(passwordError, 400)

  const user = await prisma.user.findUnique({ where: { id: auth.sub } })
  if (!user) throw new ApiError('Unauthorized', 401)

  // The account has a password of the user's own choosing now, so it is no
  // longer "awaiting setup" — and any outstanding invitation link that could
  // otherwise overwrite this password is invalidated.
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await hashPassword(parsed.data.newPassword),
        mustChangePassword: false,
        accountStatus: 'active',
      },
    })
    await invalidateOutstandingInvitations(user.id, tx)
  })

  return NextResponse.json({ success: true })
})
