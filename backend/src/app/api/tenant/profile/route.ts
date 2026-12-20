import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

function toProfile(user: { id: string; name: string; email: string; phone: string | null; unitNumber: string | null }, lease: { startDate: string; endDate: string; rentAmount: number } | null) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    unit: user.unitNumber,
    leaseStart: lease?.startDate,
    leaseEnd: lease?.endDate,
    monthlyRent: lease?.rentAmount,
  }
}

export const GET = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'tenant')
  const user = await prisma.user.findUnique({ where: { id: auth.sub } })
  if (!user) throw new ApiError('Not found', 404)
  // Most recent active lease for this tenant, falling back to the latest ended one.
  const lease = await prisma.lease.findFirst({
    where: { tenantId: user.id },
    orderBy: [{ status: 'asc' }, { startDate: 'desc' }],
  })
  return NextResponse.json(toProfile(user, lease))
})

const updateProfileSchema = z
  .object({
    name: z.string().min(1).optional(),
    phone: z.string().min(1).optional(),
  })
  .strict()

export const PATCH = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'tenant')
  const body = await request.json().catch(() => null)
  const parsed = updateProfileSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('Invalid profile update', 400)

  const user = await prisma.user.findUnique({ where: { id: auth.sub } })
  if (!user) throw new ApiError('Not found', 404)

  const updated = await prisma.user.update({ where: { id: user.id }, data: parsed.data })

  const lease = await prisma.lease.findFirst({
    where: { tenantId: updated.id },
    orderBy: [{ status: 'asc' }, { startDate: 'desc' }],
  })
  return NextResponse.json(toProfile(updated, lease))
})
