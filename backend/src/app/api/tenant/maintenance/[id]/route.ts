import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const GET = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const auth = requireRole(request, 'tenant')
  const { id } = await params

  const doc = await prisma.maintenanceRequest.findFirst({ where: { id, tenantId: auth.sub } })
  if (!doc) throw new ApiError('Maintenance request not found', 404)

  return NextResponse.json({
    id: doc.id,
    title: doc.title,
    description: doc.description,
    priority: doc.priority,
    category: doc.category,
    status: doc.status,
    createdAt: doc.createdAt.toISOString().slice(0, 10),
    images: (Array.isArray(doc.images) ? doc.images : []).map((image) => {
      if (typeof image === 'object' && image !== null && 'url' in image && typeof image.url === 'string') return image.url
      return ''
    }).filter(Boolean),
  })
})
