import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { generateReceiptPdf } from '@/lib/receipt-pdf'
import { escapeHtml, sendEmailWithStatus } from '@/lib/email'
import { requireRole, withErrorHandling, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const POST = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  const auth = requireRole(request, 'tenant')
  const { id } = await params

  const payment = await prisma.payment.findFirst({ where: { id, tenantId: auth.sub } })
  if (!payment) throw new ApiError('Payment not found', 404)
  if (payment.status !== 'paid') throw new ApiError('Receipt not available for this payment', 404)

  const tenant = await prisma.user.findUnique({ where: { id: auth.sub }, select: { email: true } })
  if (!tenant?.email) throw new ApiError('Tenant email not found', 404)

  const pdf = await generateReceiptPdf({
    receiptNumber: payment.id.slice(-8).toUpperCase(),
    tenantName: payment.tenantName,
    unitNumber: payment.unitNumber,
    amount: payment.amount,
    date: payment.date,
    method: payment.method,
  })

  const delivery = await sendEmailWithStatus({
    to: tenant.email,
    subject: 'Your Plaza OS payment receipt',
    html: `<p>Hello ${escapeHtml(payment.tenantName)},</p><p>Your payment receipt is attached.</p>`,
    attachments: [{ filename: `receipt-${payment.id}.pdf`, content: pdf }],
  })

  if (delivery.status === 'not_configured') {
    throw new ApiError('Email delivery is not configured', 503)
  }
  if (delivery.status === 'failed') {
    throw new ApiError('Unable to email the receipt. Please try again.', 502)
  }

  return NextResponse.json({ success: true })
})
