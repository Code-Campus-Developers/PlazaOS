import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createAutomaticRentReminders } from '@/lib/auto-rent-reminders'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    rentCharge: { findMany: vi.fn() },
    reminder: { create: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}))

describe('createAutomaticRentReminders', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('creates one automatic Reminder per due/overdue charge that has none yet', async () => {
    vi.mocked(prisma.rentCharge.findMany).mockResolvedValue([
      { id: 'charge-1', tenantId: 'tenant-1', amount: 500, period: '2026-08-01 to 2027-07-31', dueDate: '2026-08-01', status: 'overdue' },
    ] as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ name: 'Jane Doe' } as never)

    const result = await createAutomaticRentReminders(new Date('2026-08-13'))

    expect(result.created).toBe(1)
    expect(prisma.reminder.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        sourceRentChargeId: 'charge-1',
        targets: { create: { tenantId: 'tenant-1' } },
        type: 'automatic',
        status: 'scheduled',
      }),
    })
  })

  it('excludes charges that already have an automatic reminder', async () => {
    vi.mocked(prisma.rentCharge.findMany).mockResolvedValue([] as never)

    const result = await createAutomaticRentReminders(new Date('2026-08-13'))

    expect(prisma.rentCharge.findMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        status: { in: ['due', 'overdue'] },
        reminder: null,
      }),
    })
    expect(result.created).toBe(0)
    expect(prisma.reminder.create).not.toHaveBeenCalled()
  })

  it('tolerates a duplicate-key race from a concurrent run without throwing', async () => {
    vi.mocked(prisma.rentCharge.findMany).mockResolvedValue([
      { id: 'charge-1', tenantId: 'tenant-1', amount: 500, period: '2026-08-01 to 2027-07-31', dueDate: '2026-08-01', status: 'due' },
    ] as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ name: 'Jane Doe' } as never)
    vi.mocked(prisma.reminder.create).mockRejectedValue({ code: 'P2002' })

    const result = await createAutomaticRentReminders(new Date('2026-08-13'))

    expect(result.created).toBe(0)
  })
})
