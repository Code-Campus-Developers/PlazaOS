import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { buildReceiptUrl } from '@/lib/receipt-token'
import { initializeTransaction, paystackCurrency } from '@/lib/paystack'
import { publicAppUrl } from '@/lib/app-url'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'
import { reconcileStalePendingPayment } from '@/lib/reconcile-pending-payment'
import { lockRentCharge } from '@/lib/lock-rent-charge'
import { ANNUAL_RENT_PERIOD_REGEX } from '@/lib/annual-rent-charge'

export { corsOptions as OPTIONS }

const PAYMENT_STATUSES = ['paid', 'pending', 'failed', 'refunded'] as const

function toPublicPayment(payment: { id: string; amount: number; date: string; method: string; status: string; tenantId: string }, origin: string) {
  return {
    id: payment.id,
    amount: payment.amount,
    date: payment.date,
    method: payment.method,
    status: payment.status,
    receiptUrl: payment.status === 'paid' ? buildReceiptUrl(origin, payment.id, payment.tenantId) : undefined,
  }
}

export const GET = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'tenant')
  const { searchParams } = new URL(request.url)
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const pageSize = Math.min(100, Math.max(1, Number(searchParams.get('pageSize')) || 10))

  const where = { tenantId: auth.sub }
  const [docs, total, statusGroups] = await Promise.all([
    prisma.payment.findMany({
      where,
      orderBy: { date: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.payment.count({ where }),
    prisma.payment.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
    }),
  ])

  const statusCounts = Object.fromEntries(PAYMENT_STATUSES.map((status) => {
    const group = statusGroups.find((item) => item.status === status)
    return [status, group?._count._all ?? 0]
  }))

  return NextResponse.json({ data: docs.map((doc) => toPublicPayment(doc, request.nextUrl.origin)), total, statusCounts })
})

const createPaymentSchema = z
  .object({
    rentChargeId: z.string().min(1),
    amount: z.number().min(50, 'Payment amount is below Paystack’s minimum for NGN').refine((amount) => Math.abs(amount * 100 - Math.round(amount * 100)) < 0.001, 'Amount can have at most 2 decimal places'),
  })
  .strict()

// Creates a `pending` Payment for a specific, tenant-owned `RentCharge`, then
// starts a Paystack transaction for that exact server-validated installment.
// We only ever respond `success: true` once the gateway call itself has
// succeeded — the actual `paid`/`failed` transition happens asynchronously via
// the /webhooks/payment-gateway route once Paystack confirms the outcome, never here.
export const POST = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'tenant')
  const body = await request.json().catch(() => null)
  const parsed = createPaymentSchema.safeParse(body)
  if (!parsed.success) throw new ApiError(parsed.error.issues[0]?.message ?? 'A rentChargeId and payment amount are required', 400)

  const user = await prisma.user.findUnique({ where: { id: auth.sub } })
  if (!user) throw new ApiError('Not found', 404)

  const rentCharge = await prisma.rentCharge.findUnique({ where: { id: parsed.data.rentChargeId } })
  if (!rentCharge || rentCharge.tenantId !== auth.sub) throw new ApiError('Rent charge not found', 404)
  if (!ANNUAL_RENT_PERIOD_REGEX.test(rentCharge.period)) throw new ApiError('This rent charge cannot be paid online', 400)
  if (rentCharge.status === 'paid') throw new ApiError('This rent charge has already been paid', 409)
  if (rentCharge.status === 'upcoming') throw new ApiError('This rent charge is not due yet', 400)

  // Only one in-flight payment per charge is allowed. Successful installments
  // remain in the ledger and reduce the balance for the next payment.
  const existing = await prisma.payment.findFirst({
    where: { rentChargeId: rentCharge.id, status: 'pending' },
  })
  if (existing) {
    const outcome = await reconcileStalePendingPayment(existing)
    if (outcome !== 'released') {
      throw new ApiError('A payment for this rent charge is already in progress', 409)
    }
  }

  // Resolve the callback URL before any record is created: a misconfigured
  // FRONTEND_URL must fail loudly, and it must not leave a `pending` payment
  // behind that would block the tenant from ever retrying this charge.
  const frontendUrl = publicAppUrl()

  let payment
  try {
    payment = await prisma.$transaction(async (tx) => {
      await lockRentCharge(tx, rentCharge.id)
      const pending = await tx.payment.findFirst({ where: { rentChargeId: rentCharge.id, status: 'pending' } })
      if (pending) throw new ApiError('A payment for this rent charge is already in progress', 409)
      const paid = await tx.payment.aggregate({
        where: { rentChargeId: rentCharge.id, status: 'paid' },
        _sum: { amount: true },
      })
      const balance = Math.max(0, rentCharge.amount - (paid._sum.amount ?? 0))
      if (parsed.data.amount > balance + 0.001) {
        throw new ApiError(`Payment amount cannot be more than the remaining balance of ${balance}`, 400)
      }

      return tx.payment.create({ data: {
        tenantId: user.id,
        tenantName: user.name,
        unitId: user.unitId,
        unitNumber: user.unitNumber ?? 'unassigned',
        rentChargeId: rentCharge.id,
        amount: parsed.data.amount,
        currency: paystackCurrency(),
        method: 'gateway',
        status: 'pending',
        date: new Date().toISOString().slice(0, 10),
      } })
    })
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002') {
      throw new ApiError('A payment for this rent charge is already in progress', 409)
    }
    throw err
  }

  const reference = `plazaos-${payment.id}`

  try {
    const transaction = await initializeTransaction({
      email: user.email,
      amount: parsed.data.amount,
      reference,
      callbackUrl: `${frontendUrl}/tenant/payments`,
      metadata: { paymentId: payment.id, rentChargeId: rentCharge.id, tenantId: user.id },
    })

    payment = await prisma.payment.update({
      where: { id: payment.id },
      data: { gatewayReference: transaction.reference },
    })

    return NextResponse.json({ success: true, id: payment.id, reference: transaction.reference, accessCode: transaction.access_code })
  } catch (err) {
    // The gateway call failed — mark the pending record failed (never delete,
    // to preserve the audit trail) and don't report success.
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed' } })
    console.error('Failed to initialize Paystack transaction', err)
    if (err instanceof Error && /no active channel/i.test(err.message)) {
      throw new ApiError('Paystack has no active payment channel for this account in the current mode. Enable a payment method in the Paystack dashboard and try again.', 502)
    }
    throw new ApiError('Unable to start payment. Please try again.', 502)
  }
})
