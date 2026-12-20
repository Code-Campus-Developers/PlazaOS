import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

const evictSchema = z.object({ reason: z.string().min(1).optional() }).strict()

export const POST = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const body = await request.json().catch(() => null)
  const parsed = evictSchema.safeParse(body ?? {})
  if (!parsed.success) throw new ApiError('Invalid eviction request', 400)

  const user = await prisma.user.findFirst({ where: { id, role: 'tenant' } })
  if (!user) throw new ApiError('Tenant not found', 404)
  if (user.status === 'inactive') throw new ApiError('Tenant is already evicted/inactive', 409)

  await prisma.$transaction(async (tx) => {
    if (user.unitId) {
      await tx.unit.updateMany({
        where: { id: user.unitId, tenantId: user.id },
        data: { tenantId: null, tenantName: null, status: 'vacant' },
      })
    }
    await tx.lease.updateMany({
      where: { tenantId: user.id, status: 'active' },
      data: { status: 'ended' },
    })
    await tx.user.update({
      where: { id: user.id },
      data: {
        status: 'inactive',
        evictionReason: parsed.data.reason ?? null,
        evictedAt: new Date(),
      },
    })
  })

  return NextResponse.json({ success: true, reason: parsed.data.reason ?? null })
})
