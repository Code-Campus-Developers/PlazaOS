import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const GET = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ paymentId: string }> }) => {
  requireRole(request, 'admin')
  const { paymentId } = await params

  const payment = await prisma.payment.findUnique({ where: { id: paymentId } })
  if (!payment) throw new ApiError('Payment not found', 404)

  const recorder = payment.recordedBy
    ? await prisma.user.findUnique({ where: { id: payment.recordedBy }, select: { name: true } })
    : null

  return NextResponse.json({
    id: payment.id,
    tenantId: payment.tenantId,
    tenantName: payment.tenantName,
    unitNumber: payment.unitNumber,
    amount: payment.amount,
    method: payment.method,
    status: payment.status,
    date: payment.date,
    note: payment.note,
    recordedBy: recorder?.name,
    receiptAvailable: payment.status === 'paid',
  })
})
