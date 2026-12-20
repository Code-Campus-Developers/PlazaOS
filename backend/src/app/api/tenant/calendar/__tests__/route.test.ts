import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from '@/app/api/tenant/calendar/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    calendarEvent: { findMany: vi.fn() },
    rentCharge: { findMany: vi.fn() },
    lease: { findMany: vi.fn() },
    reminder: { findMany: vi.fn() },
  },
}))

function tenantRequest(sub = 'tenant-1') {
  const token = signToken({ sub, role: 'tenant' })
  return new NextRequest('http://localhost/api/tenant/calendar', { headers: { authorization: `Bearer ${token}` } })
}

function mockEmpty() {
  vi.mocked(prisma.calendarEvent.findMany).mockResolvedValue([])
  vi.mocked(prisma.rentCharge.findMany).mockResolvedValue([])
  vi.mocked(prisma.lease.findMany).mockResolvedValue([])
  vi.mocked(prisma.reminder.findMany).mockResolvedValue([])
}

describe('GET /tenant/calendar', () => {
  beforeEach(() => vi.clearAllMocks())

  it('scopes CalendarEvent to own-or-broadcast, RentCharge/Lease to own, Reminder to own-or-everyone', async () => {
    mockEmpty()

    await GET(tenantRequest('tenant-1'), undefined as never)

    expect(prisma.calendarEvent.findMany).toHaveBeenCalledWith({
      where: { OR: [{ tenantId: 'tenant-1' }, { tenantId: null }] },
    })
    expect(prisma.rentCharge.findMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', status: { not: 'paid' }, period: { contains: ' to ' } },
    })
    expect(prisma.lease.findMany).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', status: 'active' } })
    expect(prisma.reminder.findMany).toHaveBeenCalledWith({
      where: { status: 'scheduled', OR: [{ target: 'everyone' }, { targets: { some: { tenantId: 'tenant-1' } } }] },
    })
  })

  it('merges and sorts all 4 sources by date', async () => {
    vi.mocked(prisma.calendarEvent.findMany).mockResolvedValue([{ id: 'evt-1', title: 'Fire drill', date: '2026-08-15', type: 'other' }] as never)
    vi.mocked(prisma.rentCharge.findMany).mockResolvedValue([{ id: 'rc-1', period: '2026-08-01 to 2027-07-31', dueDate: '2026-08-05' }] as never)
    vi.mocked(prisma.lease.findMany).mockResolvedValue([{ id: 'lease-1', endDate: '2026-08-20' }] as never)
    vi.mocked(prisma.reminder.findMany).mockResolvedValue([{ id: 'rem-1', title: 'Reminder', scheduledFor: '2026-08-01' }] as never)

    const response = await GET(tenantRequest(), undefined as never)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json).toHaveLength(4)
    expect(json.map((item: { date: string }) => item.date)).toEqual(['2026-08-01', '2026-08-05', '2026-08-15', '2026-08-20'])
  })

  it('rejects an admin-role token with 403', async () => {
    const token = signToken({ sub: 'admin-1', role: 'admin' })
    const response = await GET(
      new NextRequest('http://localhost/api/tenant/calendar', { headers: { authorization: `Bearer ${token}` } }),
      undefined as never,
    )
    expect(response.status).toBe(403)
  })
})
