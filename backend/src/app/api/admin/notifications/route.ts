import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const GET = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'admin')

  const docs = await prisma.notification.findMany({
    where: { audience: 'admin', OR: [{ recipientId: null }, { recipientId: auth.sub }] },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
  })

  return NextResponse.json(
    docs.map((doc) => ({
      id: doc.id,
      type: doc.type,
      title: doc.title,
      body: doc.body,
      date: doc.date,
      read: doc.read,
    })),
  )
})
