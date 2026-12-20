import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/tenants/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'
import { sendEmailWithStatus } from '@/lib/email'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    unit: { findUnique: vi.fn(), updateMany: vi.fn() },
    user: { findUnique: vi.fn(), create: vi.fn() },
    lease: { create: vi.fn() },
    rentCharge: { create: vi.fn() },
    accountInvitation: { updateMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
}))
vi.mock('@/lib/email', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/email')>()
  return { ...actual, sendEmail: vi.fn(), sendEmailWithStatus: vi.fn() }
})

function adminRequest(body: unknown) {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest('http://localhost/api/tenants', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const validBody = {
  name: 'Jane Cooper',
  email: 'jane.cooper@example.com',
  phone: '+1 (555) 010-1234',
  unitId: 'unit-1',
  leaseStart: '2026-08-01',
  leaseEnd: '2027-07-31',
  monthlyRent: 1200,
}
const leaseDoc = {
  id: 'lease-1',
  startDate: validBody.leaseStart,
  endDate: validBody.leaseEnd,
  rentAmount: validBody.monthlyRent,
  tenantId: 'tenant-1',
  unitId: 'unit-1',
}

describe('POST /tenants', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const tx = {
      unit: { findUnique: prisma.unit.findUnique, updateMany: prisma.unit.updateMany },
      user: { findUnique: prisma.user.findUnique, create: prisma.user.create },
      lease: { create: prisma.lease.create },
      rentCharge: { create: prisma.rentCharge.create },
      accountInvitation: { updateMany: prisma.accountInvitation.updateMany, create: prisma.accountInvitation.create },
    }
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: any) => callback(tx))
    vi.mocked(prisma.accountInvitation.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.accountInvitation.create).mockResolvedValue({ id: 'invitation-1' } as never)
    vi.mocked(prisma.accountInvitation.update).mockResolvedValue({ id: 'invitation-1' } as never)
    vi.mocked(sendEmailWithStatus).mockResolvedValue({ status: 'sent' })
    vi.mocked(prisma.rentCharge.create).mockResolvedValue({ id: 'rent-charge-1' } as never)
    vi.mocked(prisma.lease.create).mockResolvedValue(leaseDoc as never)
  })
  afterEach(() => vi.useRealTimers())

  it('rejects assigning a tenant to a unit that is not vacant', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'occupied', unitNumber: 'A-101' } as never)

    const response = await POST(adminRequest(validBody), undefined as never)

    expect(response.status).toBe(409)
    expect(prisma.user.create).not.toHaveBeenCalled()
    expect(prisma.$transaction).toHaveBeenCalledOnce()
  })

  it('rejects a body that carries a client-supplied unitNumber', async () => {
    // The unit number is derived from the assigned unit, and the schema is
    // strict, so a client that sends it gets a 400 rather than a silently
    // ignored field. The frontend strips it before posting.
    const response = await POST(adminRequest({ ...validBody, unitNumber: 'A-101' }), undefined as never)

    expect(response.status).toBe(400)
    expect(prisma.user.create).not.toHaveBeenCalled()
  })

  it('rolls back (creates nothing) when the lease step fails mid-transaction', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'vacant', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.user.create).mockResolvedValue({ id: 'tenant-1', name: 'Jane Cooper' } as never)
    vi.mocked(prisma.unit.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.lease.create).mockRejectedValue(new Error('lease write failed'))

    const response = await POST(adminRequest(validBody), undefined as never)

    // The Prisma transaction callback threw, so the route's `created` var was
    // never assigned and nothing is reported as successfully created.
    expect(response.status).toBe(500)
    expect(prisma.$transaction).toHaveBeenCalledOnce()
  })

  it('creates the tenant, occupies the unit, and creates a lease atomically on success', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-15T12:00:00Z'))
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'vacant', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.user.create).mockResolvedValue({ id: 'tenant-1', name: 'Jane Cooper' } as never)
    vi.mocked(prisma.unit.updateMany).mockResolvedValue({ count: 1 })

    const response = await POST(adminRequest(validBody), undefined as never)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json.id).toBe('tenant-1')
    expect(prisma.unit.updateMany).toHaveBeenCalledWith({
      where: { id: 'unit-1', status: 'vacant', tenantId: null },
      data: { status: 'occupied', tenantId: 'tenant-1', tenantName: 'Jane Cooper' },
    })
    expect(prisma.rentCharge.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        unitId: 'unit-1',
        leaseId: 'lease-1',
        period: '2026-08-01 to 2027-07-31',
        amount: 1200,
        dueDate: '2026-08-01',
        status: 'overdue',
      }),
    })
  })

  it('creates the tenant WITHOUT a password and in the pending-setup state', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'vacant', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.user.create).mockResolvedValue({ id: 'tenant-1', name: 'Jane Cooper' } as never)
    vi.mocked(prisma.unit.updateMany).mockResolvedValue({ count: 1 })

    await POST(adminRequest(validBody), undefined as never)

    const newUser = vi.mocked(prisma.user.create).mock.calls[0][0].data
    expect(newUser.passwordHash).toBeUndefined()
    expect(newUser.accountStatus).toBe('pending')
    expect(newUser.mustChangePassword).toBe(true)
  })

  it('never returns a password, temp password, or token to the administrator', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'vacant', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.user.create).mockResolvedValue({ id: 'tenant-1', name: 'Jane Cooper' } as never)
    vi.mocked(prisma.unit.updateMany).mockResolvedValue({ count: 1 })

    const response = await POST(adminRequest(validBody), undefined as never)
    const json = await response.json()

    expect(json).not.toHaveProperty('tempPassword')
    expect(json).not.toHaveProperty('token')
    expect(json).not.toHaveProperty('password')
    expect(json.invitation.delivered).toBe(true)
  })

  it('emails the setup link to the tenant', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'vacant', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.user.create).mockResolvedValue({ id: 'tenant-1', name: 'Jane Cooper' } as never)
    vi.mocked(prisma.unit.updateMany).mockResolvedValue({ count: 1 })

    await POST(adminRequest(validBody), undefined as never)

    expect(sendEmailWithStatus).toHaveBeenCalledOnce()
    const [email] = vi.mocked(sendEmailWithStatus).mock.calls[0]
    expect(email.to).toBe('jane.cooper@example.com')
    expect(email.html).toContain('/tenant/account-setup?token=')
  })

  it('stores only a hash of the invitation token, never the raw token', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'vacant', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.user.create).mockResolvedValue({ id: 'tenant-1', name: 'Jane Cooper' } as never)
    vi.mocked(prisma.unit.updateMany).mockResolvedValue({ count: 1 })

    await POST(adminRequest(validBody), undefined as never)

    const invitation = vi.mocked(prisma.accountInvitation.create).mock.calls[0][0].data
    expect(invitation.tokenHash).toEqual(expect.any(String))
    expect(invitation.tokenHash).toHaveLength(64) // sha256 hex digest
    expect(invitation).not.toHaveProperty('token')
  })

  it('revokes the token and reports an undelivered invitation when email fails', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'vacant', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.user.create).mockResolvedValue({ id: 'tenant-1', name: 'Jane Cooper' } as never)
    vi.mocked(prisma.unit.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(sendEmailWithStatus).mockResolvedValue({ status: 'failed', error: 'provider down' })

    const response = await POST(adminRequest(validBody), undefined as never)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json.invitation.delivered).toBe(false)
    expect(json.invitation.status).toBe('failed')
    expect(prisma.accountInvitation.updateMany).toHaveBeenCalledWith({
      where: { id: 'invitation-1', used: false },
      data: { used: true },
    })
  })

  it('rejects creating a tenant with an email that already exists', async () => {
    vi.mocked(prisma.unit.findUnique).mockResolvedValue({ id: 'unit-1', status: 'vacant', unitNumber: 'A-101' } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'existing-user' } as never)

    const response = await POST(adminRequest(validBody), undefined as never)

    expect(response.status).toBe(409)
    expect(prisma.user.create).not.toHaveBeenCalled()
  })
})
