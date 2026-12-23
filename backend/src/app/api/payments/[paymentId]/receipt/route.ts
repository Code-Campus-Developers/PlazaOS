import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { generateReceiptPdf } from '@/lib/receipt-pdf'
import { requireRole, withErrorHandling, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

// Admin, any payment — part of §3.2's admin surface but grouped with the
// tenant receipt route here since both belong to §6 (receipts aren't
// gated behind the rest of the admin CRUD build-out).
export const GET = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ paymentId: string }> }) => {
  requireRole(request, 'admin')
  const { paymentId } = await params

  const payment = await prisma.payment.findUnique({ where: { id: paymentId } })
  if (!payment) throw new ApiError('Not found', 404)
  if (payment.status !== 'paid') throw new ApiError('Receipt not available for this payment', 404)

  const pdf = await generateReceiptPdf({
    receiptNumber: payment.id.slice(-8).toUpperCase(),
    tenantName: payment.tenantName,
    unitNumber: payment.unitNumber,
    amount: payment.amount,
    date: payment.date,
    method: payment.method,
  })

  return new NextResponse(new Uint8Array(pdf), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="receipt-${payment.id}.pdf"`,
    },
  })
})
