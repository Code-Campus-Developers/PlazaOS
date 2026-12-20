import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const POST = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const auth = requireRole(request, 'admin')
  const { id } = await params

  const result = await prisma.notification.updateMany({
    where: { id, audience: 'admin', OR: [{ recipientId: null }, { recipientId: auth.sub }] },
    data: { read: true },
  })
  if (result.count === 0) throw new ApiError('Not found', 404)

  return NextResponse.json({ success: true })
})
