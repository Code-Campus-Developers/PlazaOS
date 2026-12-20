import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const GET = withErrorHandling(async (request: NextRequest) => {
  requireRole(request, 'admin')
  const units = await prisma.unit.findMany({ distinct: ['floor'], select: { floor: true } })
  const floors = units.map(({ floor }) => floor)
  return NextResponse.json(floors.sort((a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })))
})
