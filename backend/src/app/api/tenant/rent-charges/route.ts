import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ANNUAL_RENT_PERIOD_REGEX, ensureRentChargesForLease } from '@/lib/annual-rent-charge'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

// Lets the tenant see which of their own rent charges are payable before
// initiating a gateway payment against one — see BACKEND_BUILD_PLAN.md §7.
export const GET = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'tenant')

  const lease = await prisma.lease.findFirst({
    where: { tenantId: auth.sub, status: 'active' },
    orderBy: { startDate: 'desc' },
  })
  if (lease) await ensureRentChargesForLease(lease)
  const docs = (await prisma.rentCharge.findMany({
    where: { tenantId: auth.sub, status: { not: 'paid' }, period: { contains: ' to ' } },
    orderBy: { dueDate: 'asc' },
  })).filter((charge) => ANNUAL_RENT_PERIOD_REGEX.test(charge.period))

  const paidByCharge = docs.length
    ? await prisma.payment.groupBy({
        by: ['rentChargeId'],
        where: { rentChargeId: { in: docs.map((doc) => doc.id) }, status: 'paid' },
        _sum: { amount: true },
      })
    : []
  const paidAmounts = new Map(paidByCharge.map((row) => [row.rentChargeId, row._sum.amount ?? 0]))

  return NextResponse.json({
    data: docs.map((doc) => ({
      id: doc.id,
      period: doc.period,
      amount: doc.amount,
      amountPaid: paidAmounts.get(doc.id) ?? 0,
      balance: Math.max(0, doc.amount - (paidAmounts.get(doc.id) ?? 0)),
      dueDate: doc.dueDate,
      status: doc.status,
    })),
  })
})
