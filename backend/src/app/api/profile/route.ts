import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireAuth, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

function toProfile(
  user: {
    id: string
    name: string
    email: string
    phone: string | null
    role: string
    unitNumber: string | null
    profileImageUrl: string | null
  },
  lease: { startDate: string; endDate: string; rentAmount: number; billingFrequency?: string } | null,
) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    profileImageUrl: user.profileImageUrl,
    unit: user.role === 'tenant' ? user.unitNumber : null,
    leaseStart: lease?.startDate,
    leaseEnd: lease?.endDate,
    monthlyRent: lease?.rentAmount,
    billingFrequency: lease?.billingFrequency ?? 'annual',
  }
}

async function getLatestLease(tenantId: string, role: string) {
  if (role !== 'tenant') return null
  return prisma.lease.findFirst({
    where: { tenantId },
    orderBy: [{ status: 'asc' }, { startDate: 'desc' }],
  })
}

export const GET = withErrorHandling(async (request: NextRequest) => {
  const auth = requireAuth(request)
  const user = await prisma.user.findUnique({ where: { id: auth.sub } })
  if (!user) throw new ApiError('Not found', 404)
  const lease = await getLatestLease(user.id, user.role)
  return NextResponse.json(toProfile(user, lease))
})

const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    phone: z.string().trim().max(40).optional(),
  })
  .strict()

export const PATCH = withErrorHandling(async (request: NextRequest) => {
  const auth = requireAuth(request)
  const body = await request.json().catch(() => null)
  const parsed = updateProfileSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('Invalid profile update', 400)

  const current = await prisma.user.findUnique({ where: { id: auth.sub } })
  if (!current) throw new ApiError('Not found', 404)

  const data = {
    ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
    ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone || null } : {}),
  }
  const updated = await prisma.user.update({ where: { id: current.id }, data })
  const lease = await getLatestLease(updated.id, updated.role)
  return NextResponse.json(toProfile(updated, lease))
})
