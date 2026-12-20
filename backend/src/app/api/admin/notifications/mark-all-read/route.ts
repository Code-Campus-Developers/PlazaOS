import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const POST = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'admin')

  await prisma.notification.updateMany({
    where: { audience: 'admin', OR: [{ recipientId: null }, { recipientId: auth.sub }], read: false },
    data: { read: true },
  })

  return NextResponse.json({ success: true })
})
