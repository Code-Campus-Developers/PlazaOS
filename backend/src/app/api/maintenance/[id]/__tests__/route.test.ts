import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { DELETE, GET, PATCH } from '@/app/api/maintenance/[id]/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    maintenanceRequest: { findUnique: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}))
vi.mock('@/lib/email', () => ({ escapeHtml: (value: string) => value, sendEmail: vi.fn() }))

function adminRequest(method: string, body?: unknown) {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest('http://localhost/api/maintenance/req-1', {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
}

function baseDoc(overrides: Record<string, unknown> = {}) {
  return {
    id: 'req-1',
    tenantId: 'tenant-1',
    tenantName: 'Jane Cooper',
    unitId: 'unit-1',
    unitNumber: 'A-101',
    title: 'Leaky faucet',
    description: 'Kitchen sink drips',
    status: 'open',
    priority: 'medium',
    images: [],
    notes: '',
    createdAt: new Date('2026-08-01'),
    resolvedAt: null,
    ...overrides,
  }
}

describe('GET /maintenance/:id', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 404 when not found', async () => {
    vi.mocked(prisma.maintenanceRequest.findUnique).mockResolvedValue(null as never)
    const response = await GET(adminRequest('GET'), { params: Promise.resolve({ id: 'req-1' }) })
    expect(response.status).toBe(404)
  })

  it('returns the maintenance request when found', async () => {
    vi.mocked(prisma.maintenanceRequest.findUnique).mockResolvedValue(baseDoc() as never)
    const response = await GET(adminRequest('GET'), { params: Promise.resolve({ id: 'req-1' }) })
    expect(response.status).toBe(200)
  })
})

describe('PATCH /maintenance/:id', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 404 when not found', async () => {
    vi.mocked(prisma.maintenanceRequest.findUnique).mockResolvedValue(null as never)
    const response = await PATCH(adminRequest('PATCH', { status: 'resolved' }), { params: Promise.resolve({ id: 'req-1' }) })
    expect(response.status).toBe(404)
  })

  describe('DELETE /maintenance/:id', () => {
    beforeEach(() => vi.clearAllMocks())

    it('only deletes open requests', async () => {
      vi.mocked(prisma.maintenanceRequest.findUnique).mockResolvedValue(baseDoc() as never)
      vi.mocked(prisma.maintenanceRequest.deleteMany).mockResolvedValue({ count: 1 })

      const response = await DELETE(adminRequest('DELETE'), { params: Promise.resolve({ id: 'req-1' }) })

      expect(response.status).toBe(200)
      expect(prisma.maintenanceRequest.deleteMany).toHaveBeenCalledWith({ where: { id: 'req-1', status: 'open' } })
    })

    it('preserves in-progress requests as history', async () => {
      vi.mocked(prisma.maintenanceRequest.findUnique).mockResolvedValue(baseDoc({ status: 'in_progress' }) as never)

      const response = await DELETE(adminRequest('DELETE'), { params: Promise.resolve({ id: 'req-1' }) })

      expect(response.status).toBe(409)
    })
  })

  it('rejects an empty update body', async () => {
    const response = await PATCH(adminRequest('PATCH', {}), { params: Promise.resolve({ id: 'req-1' }) })
    expect(response.status).toBe(400)
  })

  it('updates status', async () => {
    const doc = baseDoc()
    vi.mocked(prisma.maintenanceRequest.findUnique).mockResolvedValue(doc as never)
    vi.mocked(prisma.maintenanceRequest.update).mockResolvedValue({ ...doc, status: 'in_progress' } as never)

    const response = await PATCH(adminRequest('PATCH', { status: 'in_progress' }), { params: Promise.resolve({ id: 'req-1' }) })

    expect(response.status).toBe(200)
    expect(prisma.maintenanceRequest.update).toHaveBeenCalledWith({
      where: { id: 'req-1' },
      data: expect.objectContaining({ status: 'in_progress' }),
    })
  })

  it('emails the tenant when the maintenance status changes', async () => {
    const doc = baseDoc()
    vi.mocked(prisma.maintenanceRequest.findUnique).mockResolvedValue(doc as never)
    vi.mocked(prisma.maintenanceRequest.update).mockResolvedValue({ ...doc, status: 'in_progress' } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ email: 'jane@example.com' } as never)

    const response = await PATCH(adminRequest('PATCH', { status: 'in_progress' }), { params: Promise.resolve({ id: 'req-1' }) })

    expect(response.status).toBe(200)
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'jane@example.com',
      subject: 'Maintenance request update: Leaky faucet',
    }))
  })

  it('auto-sets resolvedAt to today when status becomes resolved with no explicit resolvedAt', async () => {
    const doc = baseDoc()
    vi.mocked(prisma.maintenanceRequest.findUnique).mockResolvedValue(doc as never)
    vi.mocked(prisma.maintenanceRequest.update).mockResolvedValue({ ...doc, status: 'resolved' } as never)

    await PATCH(adminRequest('PATCH', { status: 'resolved' }), { params: Promise.resolve({ id: 'req-1' }) })

    expect(prisma.maintenanceRequest.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ resolvedAt: new Date().toISOString().slice(0, 10) }),
    }))
  })

  it('honors an explicit resolvedAt (including clearing it with null)', async () => {
    const doc = baseDoc({ status: 'resolved', resolvedAt: '2026-08-01' })
    vi.mocked(prisma.maintenanceRequest.findUnique).mockResolvedValue(doc as never)
    vi.mocked(prisma.maintenanceRequest.update).mockResolvedValue({ ...doc, resolvedAt: null } as never)

    await PATCH(adminRequest('PATCH', { resolvedAt: null }), { params: Promise.resolve({ id: 'req-1' }) })

    expect(prisma.maintenanceRequest.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ resolvedAt: null }),
    }))
  })

  it('rejects a tenant-role token with 403', async () => {
    const token = signToken({ sub: 'tenant-1', role: 'tenant' })
    const request = new NextRequest('http://localhost/api/maintenance/req-1', {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'resolved' }),
    })
    const response = await PATCH(request, { params: Promise.resolve({ id: 'req-1' }) })
    expect(response.status).toBe(403)
  })
})
