import { NextRequest, NextResponse } from 'next/server'
import type { Prisma, Unit as UnitRecord } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { parsePageParams } from '@/lib/list-query'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

function toPublicUnit(doc: UnitRecord) {
  return {
    id: doc.id,
    unitNumber: doc.unitNumber,
    floor: doc.floor,
    sizeSqft: doc.sizeSqft,
    monthlyRent: doc.monthlyRent,
    status: doc.status,
    tenantId: doc.tenantId ?? undefined,
    tenantName: doc.tenantName ?? undefined,
  }
}

const SORT_FIELDS = ['unitNumber', 'floor', 'sizeSqft', 'monthlyRent', 'status'] as const

// §4's list-endpoint contract: always `{ data, total, page, pageSize }`, and
// an unrecognized `sortBy` is a 400, never silently ignored.
export const GET = withErrorHandling(async (request: NextRequest) => {
  requireRole(request, 'admin')
  const { searchParams } = new URL(request.url)
  const search = searchParams.get('search')?.trim() ?? ''
  const status = searchParams.get('status')
  const floor = searchParams.get('floor')
  const sortBy = searchParams.get('sortBy') ?? 'unitNumber'
  const sortDir = searchParams.get('sortDir') === 'desc' ? 'desc' : 'asc'
  const { page, pageSize } = parsePageParams(searchParams)

  if (!SORT_FIELDS.includes(sortBy as (typeof SORT_FIELDS)[number])) throw new ApiError(`Invalid sortBy: ${sortBy}`, 400)

  const where: Prisma.UnitWhereInput = {}
  if (search) where.unitNumber = { contains: search, mode: 'insensitive' }
  if (status && status !== 'all') where.status = status
  if (floor && floor !== 'all') where.floor = floor

  const [docs, total] = await Promise.all([
    prisma.unit.findMany({
      where,
      orderBy: { [sortBy as (typeof SORT_FIELDS)[number]]: sortDir },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.unit.count({ where }),
  ])

  return NextResponse.json({ data: docs.map(toPublicUnit), total, page, pageSize })
})

const createUnitSchema = z
  .object({
    unitNumber: z.string().min(1),
    floor: z.string().min(1),
    sizeSqft: z.number().positive(),
    monthlyRent: z.number().positive(),
    status: z.enum(['occupied', 'vacant', 'maintenance']).optional(),
  })
  .strict()

export const POST = withErrorHandling(async (request: NextRequest) => {
  requireRole(request, 'admin')
  const body = await request.json().catch(() => null)
  const parsed = createUnitSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('unitNumber, floor, sizeSqft, and yearly rent are required', 400)

  const existing = await prisma.unit.findUnique({ where: { unitNumber: parsed.data.unitNumber } })
  if (existing) throw new ApiError('A unit with this number already exists', 409)

  const doc = await prisma.unit.create({
    data: {
      unitNumber: parsed.data.unitNumber,
      floor: parsed.data.floor,
      sizeSqft: parsed.data.sizeSqft,
      monthlyRent: parsed.data.monthlyRent,
      status: parsed.data.status ?? 'vacant',
    },
  })

  return NextResponse.json({ success: true, id: doc.id })
})
