import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { buildReceiptUrl } from '@/lib/receipt-token'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const GET = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const auth = requireRole(request, 'tenant')
  const { id } = await params

  const payment = await prisma.payment.findFirst({ where: { id, tenantId: auth.sub } })
  if (!payment) throw new ApiError('Not found', 404)

  return NextResponse.json({
    id: payment.id,
    amount: payment.amount,
    date: payment.date,
    method: payment.method,
    status: payment.status,
    receiptUrl:
      payment.status === 'paid'
        ? buildReceiptUrl(request.nextUrl.origin, payment.id, payment.tenantId)
        : undefined,
  })
})
