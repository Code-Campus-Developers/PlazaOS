import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const POST = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const restored = await prisma.user.updateMany({
    where: { id, role: 'tenant', archivedAt: { not: null } },
    data: { archivedAt: null },
  })
  if (restored.count !== 1) {
    const tenant = await prisma.user.findFirst({ where: { id, role: 'tenant' }, select: { id: true } })
    if (!tenant) throw new ApiError('Tenant not found', 404)
    throw new ApiError('Tenant is not archived', 409)
  }
  return NextResponse.json({ success: true })
})
