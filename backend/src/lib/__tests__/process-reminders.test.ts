import { describe, it, expect, vi, beforeEach } from 'vitest'
import { processReminders } from '@/lib/process-reminders'
import { prisma } from '@/lib/prisma'
import { sendEmail } from '@/lib/email'

vi.mock('@/lib/prisma', () => ({
  prisma: {
    reminder: { findMany: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    notification: { createMany: vi.fn(), create: vi.fn() },
    user: { findMany: vi.fn() },
    $transaction: vi.fn((operations: Promise<unknown>[]) => Promise.all(operations)),
  },
}))
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn() }))

describe('processReminders', () => {
  beforeEach(() => {
    // resetAllMocks (not clearAllMocks) so a mockRejectedValue/mockResolvedValue
    // set by one test can't leak its implementation into the next test.
    vi.resetAllMocks()
    vi.mocked(prisma.$transaction).mockImplementation((operations: any) => Promise.all(operations) as never)
  })

  it('sends a due reminder exactly once: claims it, notifies, emails, and reports it as sent', async () => {
    const reminder = {
      id: 'reminder-1',
      status: 'scheduled',
      scheduledFor: '2026-08-01',
      target: 'tenant',
      targets: [{ tenantId: 'tenant-1' }],
      targetLabel: 'Jane Cooper',
      title: 'Rent due',
      message: 'Your rent is due',
    }
    vi.mocked(prisma.reminder.findMany).mockResolvedValue([reminder] as never)
    vi.mocked(prisma.reminder.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: 'tenant-1', email: 'jane@example.com' }] as never)

    const result = await processReminders(new Date('2026-08-13'))

    expect(result).toEqual({ sent: 1, failed: 0 })
    expect(prisma.reminder.updateMany).toHaveBeenCalledWith({
      where: { id: 'reminder-1', status: 'scheduled' },
      data: { status: 'sent' },
    })
    expect(prisma.notification.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ audience: 'tenant', recipientId: 'tenant-1' })],
    })
    expect(prisma.notification.create).toHaveBeenCalledWith({ data: expect.objectContaining({ audience: 'admin' }) })
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'jane@example.com' }))
  })

  it('skips a reminder a concurrent run already claimed, without double-sending', async () => {
    const reminder = { id: 'reminder-1', status: 'scheduled', scheduledFor: '2026-08-01', target: 'tenant', targets: [{ tenantId: 'tenant-1' }] }
    vi.mocked(prisma.reminder.findMany).mockResolvedValue([reminder] as never)
    // Another process already flipped it to 'sent' between the query and the claim attempt.
    vi.mocked(prisma.reminder.updateMany).mockResolvedValue({ count: 0 })

    const result = await processReminders(new Date('2026-08-13'))

    expect(result).toEqual({ sent: 0, failed: 0 })
    expect(prisma.notification.createMany).not.toHaveBeenCalled()
  })

  it('marks a reminder failed (not sent) if notification/email delivery throws, and keeps processing', async () => {
    const reminder = { id: 'reminder-1', status: 'scheduled', scheduledFor: '2026-08-01', target: 'tenant', targets: [{ tenantId: 'tenant-1' }] }
    vi.mocked(prisma.reminder.findMany).mockResolvedValue([reminder] as never)
    vi.mocked(prisma.reminder.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.notification.createMany).mockRejectedValue(new Error('db down'))

    const result = await processReminders(new Date('2026-08-13'))

    expect(result).toEqual({ sent: 0, failed: 1 })
    expect(prisma.reminder.update).toHaveBeenCalledWith({
      where: { id: 'reminder-1' },
      data: { status: 'failed' },
    })
  })

  it('broadcasts to every tenant when target is "everyone"', async () => {
    const reminder = {
      id: 'reminder-1',
      status: 'scheduled',
      scheduledFor: '2026-08-01',
      target: 'everyone',
      targets: [],
      targetLabel: 'Everyone',
      title: 'Building notice',
      message: 'Water shutoff tomorrow',
    }
    vi.mocked(prisma.reminder.findMany).mockResolvedValue([reminder] as never)
    vi.mocked(prisma.reminder.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.user.findMany).mockResolvedValue([
      { id: 'tenant-1', email: 'a@example.com' },
      { id: 'tenant-2', email: 'b@example.com' },
    ] as never)

    const result = await processReminders(new Date('2026-08-13'))

    expect(result).toEqual({ sent: 1, failed: 0 })
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: { role: 'tenant' },
      select: { id: true, email: true },
    })
    expect(sendEmail).toHaveBeenCalledTimes(2)
  })

  it('only queries reminders that are scheduled and due by now', async () => {
    vi.mocked(prisma.reminder.findMany).mockResolvedValue([] as never)

    await processReminders(new Date('2026-08-13'))

    expect(prisma.reminder.findMany).toHaveBeenCalledWith({
      where: { status: 'scheduled', scheduledFor: { lte: '2026-08-13' } },
      include: { targets: { select: { tenantId: true } } },
    })
  })
})
