import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

function csvCell(value: string | number): string {
  const text = String(value)
  const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${safeText.replace(/"/g, '""')}"`
}

export const GET = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'tenant')
  const payments = await prisma.payment.findMany({
    where: { tenantId: auth.sub },
    orderBy: [{ date: 'desc' }, { id: 'desc' }],
    select: { id: true, date: true, amount: true, currency: true, method: true, status: true, unitNumber: true },
  })

  const rows = [
    ['Date', 'Payment ID', 'Amount', 'Currency', 'Method', 'Status', 'Unit'],
    ...payments.map((payment) => [
      payment.date,
      payment.id,
      payment.amount,
      payment.currency,
      payment.method,
      payment.status,
      payment.unitNumber,
    ]),
  ]
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="plazaos-payment-history.csv"',
      'Cache-Control': 'private, no-store',
    },
  })
})
