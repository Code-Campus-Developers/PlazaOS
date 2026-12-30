import { prisma } from '@/lib/prisma'
import { formatAmount } from './currency'
import { ANNUAL_RENT_PERIOD_REGEX } from './annual-rent-charge'

interface CreateRentRemindersResult {
  created: number
}

// Scans for tenants whose rent is due/overdue and auto-creates a `Reminder`
// for each, per BACKEND_BUILD_PLAN.md §8's "not yet built" sweep. Deliberately
// separate from `processReminders()`: this only *creates* scheduled reminders;
// the existing sweep still does all of the actual sending/notifying.
export async function createAutomaticRentReminders(now: Date = new Date()): Promise<CreateRentRemindersResult> {
  const today = now.toISOString().slice(0, 10)

  const charges = await prisma.rentCharge.findMany({
    where: {
      status: { in: ['due', 'overdue'] },
      period: { contains: ' to ' },
      reminder: null,
    },
  })

  let created = 0
  for (const charge of charges.filter((item) => ANNUAL_RENT_PERIOD_REGEX.test(item.period))) {
    const paid = await prisma.payment.aggregate({
      where: { rentChargeId: charge.id, status: 'paid' },
      _sum: { amount: true },
    })
    const balance = Math.max(0, Math.round((charge.amount - (paid._sum.amount ?? 0)) * 100) / 100)
    if (balance === 0) continue
    const tenant = await prisma.user.findUnique({ where: { id: charge.tenantId }, select: { name: true } })
    if (!tenant) continue

    try {
      await prisma.reminder.create({
        data: {
          title: charge.status === 'overdue' ? 'Rent overdue' : 'Rent due',
          message: `Your remaining rent balance of ${formatAmount(balance)} for period ${charge.period} is ${charge.status} (due ${charge.dueDate}).`,
          type: 'automatic',
          target: 'tenant',
          targetLabel: tenant.name,
          scheduledFor: today,
          status: 'scheduled',
          sourceRentChargeId: charge.id,
          targets: { create: { tenantId: charge.tenantId } },
        },
      })
      created++
    } catch (err) {
      if (typeof err !== 'object' || err === null || !('code' in err) || err.code !== 'P2002') throw err
    }
  }

  return { created }
}
