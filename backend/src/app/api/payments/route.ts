import { NextRequest, NextResponse } from 'next/server'
import type { Payment as PaymentRecord, Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { notifyPaymentOutcome } from '@/lib/notify-payment'
import { parsePageParams } from '@/lib/list-query'
import { CURRENCY } from '@/lib/currency'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'
import { reconcileStalePendingPayment } from '@/lib/reconcile-pending-payment'
import { isAnnualRentChargePeriod } from '@/lib/annual-rent-charge'

export { corsOptions as OPTIONS }

function toPublicPayment(doc: PaymentRecord, recordedByName?: string) {
  return {
    id: doc.id,
    tenantId: doc.tenantId,
    tenantName: doc.tenantName,
    unitNumber: doc.unitNumber,
    amount: doc.amount,
    method: doc.method,
    status: doc.status,
    date: doc.date,
    note: doc.note,
    recordedBy: recordedByName,
    receiptAvailable: doc.status === 'paid',
  }
}

const PAYMENT_SORT_FIELDS = ['date', 'tenantName', 'amount'] as const

// §4's list-endpoint contract — `tenantName`/`unitNumber` are already
// denormalized onto `Payment`, so this is a plain single-collection query.
export const GET = withErrorHandling(async (request: NextRequest) => {
  requireRole(request, 'admin')
  const { searchParams } = new URL(request.url)
  const search = searchParams.get('search')?.trim() ?? ''
  const status = searchParams.get('status')
  const method = searchParams.get('method')
  const sortBy = searchParams.get('sortBy') ?? 'date'
  const sortDir = searchParams.get('sortDir') === 'desc' ? 'desc' : 'asc'
  const { page, pageSize } = parsePageParams(searchParams)

  if (!PAYMENT_SORT_FIELDS.includes(sortBy as (typeof PAYMENT_SORT_FIELDS)[number])) {
    throw new ApiError(`Invalid sortBy: ${sortBy}`, 400)
  }

  const where: Prisma.PaymentWhereInput = {}
  if (search) {
    where.OR = [
      { tenantName: { contains: search, mode: 'insensitive' } },
      { unitNumber: { contains: search, mode: 'insensitive' } },
    ]
  }
  if (status && status !== 'all') where.status = status
  if (method && method !== 'all') where.method = method

  const [docs, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      orderBy: { [sortBy as (typeof PAYMENT_SORT_FIELDS)[number]]: sortDir },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.payment.count({ where }),
  ])

  const recordedByIds = docs.map((doc) => doc.recordedBy).filter((id): id is string => Boolean(id))
  const admins = recordedByIds.length
    ? await prisma.user.findMany({ where: { id: { in: recordedByIds } }, select: { id: true, name: true } })
    : []
  const adminNameById = new Map(admins.map((admin) => [admin.id, admin.name]))

  return NextResponse.json({
    data: docs.map((doc) => toPublicPayment(doc, doc.recordedBy ? adminNameById.get(doc.recordedBy) : undefined)),
    total,
    page,
    pageSize,
  })
})

const createOfflinePaymentSchema = z
  .object({
    rentChargeId: z.string().min(1),
    method: z.enum(['cash', 'bank_transfer', 'check']),
    date: z.string().min(1),
    note: z.string().optional(),
  })
  .strict()

// Admin-recorded offline payments only (`method` excludes `'gateway'`) — these
// are entered directly as `paid` since the money has already changed hands
// outside the app; see BACKEND_BUILD_PLAN.md §7. The amount always comes from
// the referenced `RentCharge`, never from the request body.
export const POST = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'admin')
  const body = await request.json().catch(() => null)
  const parsed = createOfflinePaymentSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('rentChargeId, method, and date are required', 400)

  const rentCharge = await prisma.rentCharge.findUnique({ where: { id: parsed.data.rentChargeId } })
  if (!rentCharge) throw new ApiError('Rent charge not found', 404)
  if (!isAnnualRentChargePeriod(rentCharge.period)) {
    throw new ApiError('Only annual rent charges can be paid. Monthly rent charges are no longer accepted.', 400)
  }
  if (rentCharge.status === 'paid') throw new ApiError('This rent charge has already been paid', 409)

  const tenant = await prisma.user.findFirst({ where: { id: rentCharge.tenantId, role: 'tenant' } })
  if (!tenant) throw new ApiError('Tenant not found', 404)

  // One *live* payment per rent charge — a second record for the same period
  // would double-count the amount against the tenant's balance. A refunded
  // or failed payment does not count: the money came back (or never
  // arrived), so the period can legitimately be paid again.
  const existing = await prisma.payment.findFirst({
    where: { rentChargeId: rentCharge.id, status: { in: ['pending', 'paid'] } },
  })
  if (existing) {
    if (existing.status === 'paid') throw new ApiError('This rent charge has already been paid', 409)
    const outcome = await reconcileStalePendingPayment(existing)
    if (outcome !== 'released') throw new ApiError('A payment for this rent charge already exists', 409)
  }

  // The payment record and the rent charge's status are written in one
  // transaction, so a failure between them can never leave a `paid` payment
  // against a charge that is still outstanding (a tenant billed for rent they
  // already paid, with no way to re-settle it).
  let payment: PaymentRecord
  try {
    payment = await prisma.$transaction(async (tx) => {
      const created = await tx.payment.create({
        data: {
          tenantId: tenant.id,
          tenantName: tenant.name,
          unitId: rentCharge.unitId,
          unitNumber: tenant.unitNumber ?? 'unassigned',
          rentChargeId: rentCharge.id,
          amount: rentCharge.amount,
          currency: CURRENCY,
          method: parsed.data.method,
          status: 'paid',
          date: parsed.data.date,
          note: parsed.data.note,
          recordedBy: auth.sub,
        },
      })
      await tx.rentCharge.update({ where: { id: rentCharge.id }, data: { status: 'paid' } })
      return created
    })
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002') {
      throw new ApiError('A payment for this rent charge already exists', 409)
    }
    throw err
  }

  // After the transaction commits — the notification does network I/O, which
  // must never happen inside a transaction, and a notification failure must
  // not undo a payment that was genuinely recorded.
  await notifyPaymentOutcome(payment, 'paid')

  return NextResponse.json({ success: true, id: payment.id })
})
