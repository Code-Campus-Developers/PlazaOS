import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ANNUAL_RENT_PERIOD_REGEX, ensureRentChargesForLease } from '@/lib/annual-rent-charge'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

// Not part of BACKEND_BUILD_PLAN.md §3.2's original route table, but needed
// to wire up admin/payments/PaymentNew.tsx's "record an offline payment"
// form — `POST /payments` requires a `rentChargeId`, and the frontend needs
// a way to look up a tenant's outstanding charges to pick one. Mirrors
// `GET /tenant/rent-charges` (the tenant's own equivalent) but admin-only
// and scoped to a `tenantId` query param instead of the caller's own id.
export const GET = withErrorHandling(async (request: NextRequest) => {
  requireRole(request, 'admin')
  const { searchParams } = new URL(request.url)
  const tenantId = searchParams.get('tenantId')
  if (!tenantId) throw new ApiError('tenantId is required', 400)

  const lease = await prisma.lease.findFirst({
    where: { tenantId, status: 'active' },
    orderBy: { startDate: 'desc' },
  })
  if (lease) await ensureRentChargesForLease(lease)
  const docs = (await prisma.rentCharge.findMany({
    where: { tenantId, status: { not: 'paid' }, period: { contains: ' to ' } },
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
