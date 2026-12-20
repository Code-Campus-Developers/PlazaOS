import { NextRequest, NextResponse } from 'next/server'
import type { Announcement as AnnouncementRecord } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

function toPublicAnnouncement(doc: AnnouncementRecord) {
  return {
    id: doc.id,
    title: doc.title,
    body: doc.body,
    important: doc.important,
    createdAt: doc.createdAt.toISOString().slice(0, 10),
  }
}

export const GET = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'tenant')
  const { searchParams } = new URL(request.url)
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const pageSize = Math.min(100, Math.max(1, Number(searchParams.get('pageSize')) || 10))

  const where = {
    OR: [
      { audience: 'all' },
      { audience: 'selected', audienceTenants: { some: { tenantId: auth.sub } } },
    ],
  }
  const [docs, total] = await Promise.all([
    prisma.announcement.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.announcement.count({ where }),
  ])

  return NextResponse.json({ data: docs.map(toPublicAnnouncement), total })
})
