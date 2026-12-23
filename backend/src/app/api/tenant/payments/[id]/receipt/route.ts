import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { generateReceiptPdf } from '@/lib/receipt-pdf'
import { verifyReceiptToken } from '@/lib/receipt-token'
import { requireAuth, withErrorHandling, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

// Accepts either a normal Bearer session token OR a short-lived `?token=`
// receipt token (see lib/receipt-token.ts) so a plain `<a href>` download
// link works without an Authorization header.
export const GET = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params

  const queryToken = request.nextUrl.searchParams.get('token')
  const tenantId = queryToken ? verifyReceiptToken(queryToken, id) : requireAuth(request).sub

  const payment = await prisma.payment.findFirst({ where: { id, tenantId } })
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
