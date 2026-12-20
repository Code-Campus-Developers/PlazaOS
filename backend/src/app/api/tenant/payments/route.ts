import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { buildReceiptUrl } from '@/lib/receipt-token'
import { initializeTransaction, paystackCurrency } from '@/lib/paystack'
import { publicAppUrl } from '@/lib/app-url'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'
import { reconcileStalePendingPayment } from '@/lib/reconcile-pending-payment'
import { isAnnualRentChargePeriod } from '@/lib/annual-rent-charge'

export { corsOptions as OPTIONS }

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
  const [docs, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      orderBy: { date: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.payment.count({ where }),
  ])

  return NextResponse.json({ data: docs.map((doc) => toPublicPayment(doc, request.nextUrl.origin)), total })
})

const createPaymentSchema = z
  .object({
    rentChargeId: z.string().min(1),
  })
  .strict()

// Creates a `pending` Payment for a specific, tenant-owned `RentCharge`, then
// starts a Paystack transaction for it — the amount always comes from the
// RentCharge record, never from the request body (see BACKEND_BUILD_PLAN.md §7).
// We only ever respond `success: true` once the gateway call itself has
// succeeded — the actual `paid`/`failed` transition happens asynchronously via
// the /webhooks/payment-gateway route once Paystack confirms the outcome, never here.
export const POST = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'tenant')
  const body = await request.json().catch(() => null)
  const parsed = createPaymentSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('A rentChargeId is required', 400)

  const user = await prisma.user.findUnique({ where: { id: auth.sub } })
  if (!user) throw new ApiError('Not found', 404)

  const rentCharge = await prisma.rentCharge.findUnique({ where: { id: parsed.data.rentChargeId } })
  if (!rentCharge || rentCharge.tenantId !== auth.sub) throw new ApiError('Rent charge not found', 404)
  if (!isAnnualRentChargePeriod(rentCharge.period)) {
    throw new ApiError('Only annual rent charges can be paid. Monthly rent charges are no longer accepted.', 400)
  }
  if (rentCharge.status === 'paid') throw new ApiError('This rent charge has already been paid', 409)
  if (rentCharge.status === 'upcoming') throw new ApiError('This rent charge is not due yet', 400)

  // One payment per rent charge: a second in-flight transaction for the same
  // charge would let the tenant be charged twice for one period. A stale pending
  // payment is reconciled against Paystack first; only a live one blocks.
  const existing = await prisma.payment.findFirst({
    where: { rentChargeId: rentCharge.id, status: { in: ['pending', 'paid'] } },
  })
  if (existing) {
    if (existing.status === 'paid') {
      throw new ApiError('This rent charge has already been paid', 409)
    }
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
    payment = await prisma.payment.create({ data: {
      tenantId: user.id,
      tenantName: user.name,
      unitId: user.unitId,
      unitNumber: user.unitNumber ?? 'unassigned',
      rentChargeId: rentCharge.id,
      amount: rentCharge.amount,
      currency: paystackCurrency(),
      method: 'gateway',
      status: 'pending',
      date: new Date().toISOString().slice(0, 10),
    } })
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002') {
      throw new ApiError('A payment for this rent charge is already in progress', 409)
    }
    throw err
  }

  const reference = `plazaos_${payment.id}`

  try {
    const transaction = await initializeTransaction({
      email: user.email,
      amount: rentCharge.amount,
      reference,
      callbackUrl: `${frontendUrl}/tenant/payments`,
      metadata: { paymentId: payment.id, rentChargeId: rentCharge.id, tenantId: user.id },
    })

    payment = await prisma.payment.update({
      where: { id: payment.id },
      data: { gatewayReference: transaction.reference },
    })

    return NextResponse.json({ success: true, id: payment.id, checkoutUrl: transaction.authorization_url })
  } catch (err) {
    // The gateway call failed — mark the pending record failed (never delete,
    // to preserve the audit trail) and don't report success.
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed' } })
    console.error('Failed to initialize Paystack transaction', err)
    throw new ApiError('Unable to start payment. Please try again.', 502)
  }
})
