import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { parsePageParams } from '@/lib/list-query'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

function toPublicRequest(doc: any) {
  return {
    id: doc.id,
    tenantId: doc.tenantId,
    tenantName: doc.tenantName,
    unitId: doc.unitId ?? undefined,
    unitNumber: doc.unitNumber,
    title: doc.title,
    description: doc.description,
    status: doc.status,
    priority: doc.priority,
    images: (Array.isArray(doc.images) ? doc.images : []).map((image: { url: string }) => image.url),
    notes: doc.notes ?? '',
    createdAt: doc.createdAt.toISOString().slice(0, 10),
    resolvedAt: doc.resolvedAt ?? null,
  }
}

const SORT_FIELDS = ['createdAt', 'priority', 'status'] as const

// Admin-wide view across every tenant's requests — separate from
// `GET /tenant/maintenance`, which is scoped to the authenticated tenant's
// own requests only.
export const GET = withErrorHandling(async (request: NextRequest) => {
  requireRole(request, 'admin')
  const { searchParams } = new URL(request.url)
  const search = searchParams.get('search')?.trim() ?? ''
  const status = searchParams.get('status')
  const priority = searchParams.get('priority')
  const from = searchParams.get('from')
  const to = searchParams.get('to')
  const sortBy = searchParams.get('sortBy') ?? 'createdAt'
  const sortDir = searchParams.get('sortDir') === 'desc' ? 'desc' : 'asc'
  const { page, pageSize } = parsePageParams(searchParams)

  if (!SORT_FIELDS.includes(sortBy as (typeof SORT_FIELDS)[number])) throw new ApiError(`Invalid sortBy: ${sortBy}`, 400)
  if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) || (from && to && from > to)) {
    throw new ApiError('Invalid maintenance date range', 400)
  }
  const endExclusive = to ? new Date(`${to}T00:00:00.000Z`) : undefined
  endExclusive?.setUTCDate(endExclusive.getUTCDate() + 1)
  const createdAt = from || to ? {
    ...(from && { gte: new Date(`${from}T00:00:00.000Z`) }),
    ...(endExclusive && { lt: endExclusive }),
  } : undefined

  const where = {
    ...(search && {
      OR: [
        { title: { contains: search, mode: 'insensitive' as const } },
        { tenantName: { contains: search, mode: 'insensitive' as const } },
      ],
    }),
    ...(status && status !== 'all' && { status }),
    ...(priority && priority !== 'all' && { priority }),
    ...(createdAt && { createdAt }),
  }

  const [docs, total] = await Promise.all([
    prisma.maintenanceRequest.findMany({
      where,
      orderBy: { [sortBy as (typeof SORT_FIELDS)[number]]: sortDir },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.maintenanceRequest.count({ where }),
  ])

  return NextResponse.json({ data: docs.map(toPublicRequest), total, page, pageSize })
})
