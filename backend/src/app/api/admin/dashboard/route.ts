import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ANNUAL_RENT_PERIOD_REGEX } from '@/lib/annual-rent-charge'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const GET = withErrorHandling(async (request: NextRequest) => {
  requireRole(request, 'admin')
  const [totalUnits, occupiedUnits, vacantUnits, totalTenants, activeTenants, overdueCharges, openMaintenance] =
    await Promise.all([
      prisma.unit.count(),
      prisma.unit.count({ where: { status: 'occupied' } }),
      prisma.unit.count({ where: { status: 'vacant' } }),
      prisma.user.count({ where: { role: 'tenant', archivedAt: null } }),
      prisma.user.count({ where: { role: 'tenant', status: 'active', archivedAt: null } }),
      prisma.rentCharge.findMany({
        where: { status: 'overdue', period: { contains: ' to ' } },
        select: { tenantId: true, period: true },
      }),
      prisma.maintenanceRequest.count({ where: { status: 'open' } }),
    ])
  const overdueTenantIds = new Set(
    overdueCharges.filter(({ period }) => ANNUAL_RENT_PERIOD_REGEX.test(period)).map(({ tenantId }) => tenantId),
  )

  return NextResponse.json({
    totalUnits,
    occupiedUnits,
    vacantUnits,
    totalTenants,
    activeTenants,
    overdueTenants: overdueTenantIds.size,
    openMaintenance,
  })
})
