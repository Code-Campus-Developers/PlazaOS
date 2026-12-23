import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/tenant/payments/[id]/receipt/email/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'
import { generateReceiptPdf } from '@/lib/receipt-pdf'
import { sendEmailWithStatus } from '@/lib/email'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    payment: { findFirst: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}))
vi.mock('@/lib/receipt-pdf', () => ({ generateReceiptPdf: vi.fn() }))
vi.mock('@/lib/email', () => ({
  escapeHtml: vi.fn((value: string) => value),
  sendEmailWithStatus: vi.fn(),
}))

function tenantRequest() {
  const token = signToken({ sub: 'tenant-1', role: 'tenant' })
  return new NextRequest('http://localhost/api/tenant/payments/payment-1/receipt/email', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
  })
}

describe('POST /tenant/payments/:id/receipt/email', () => {
  beforeEach(() => vi.clearAllMocks())

  it('emails a PDF for a paid payment', async () => {
    vi.mocked(prisma.payment.findFirst).mockResolvedValue({
      id: 'payment-1',
      tenantId: 'tenant-1',
      status: 'paid',
      tenantName: 'Jane Cooper',
      unitNumber: 'A-101',
      amount: 1200,
      date: '2026-08-01',
      method: 'gateway',
    } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ email: 'jane@example.com' } as never)
    vi.mocked(generateReceiptPdf).mockResolvedValue(Buffer.from('%PDF-1.4'))
    vi.mocked(sendEmailWithStatus).mockResolvedValue({ status: 'sent' })

    const response = await POST(tenantRequest(), { params: Promise.resolve({ id: 'payment-1' }) })

    expect(response.status).toBe(200)
    expect(sendEmailWithStatus).toHaveBeenCalledWith(expect.objectContaining({
      to: 'jane@example.com',
      attachments: [expect.objectContaining({ filename: 'receipt-payment-1.pdf' })],
    }))
  })

  it('does not email a payment that is not paid', async () => {
    vi.mocked(prisma.payment.findFirst).mockResolvedValue({ id: 'payment-1', status: 'pending' } as never)

    const response = await POST(tenantRequest(), { params: Promise.resolve({ id: 'payment-1' }) })

    expect(response.status).toBe(404)
    expect(sendEmailWithStatus).not.toHaveBeenCalled()
  })
})
