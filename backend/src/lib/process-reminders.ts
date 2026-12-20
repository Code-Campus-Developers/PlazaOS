import { prisma } from '@/lib/prisma'
import { sendEmail } from './email'

interface ProcessRemindersResult {
  sent: number
  failed: number
}

// Plain, reusable function containing the actual reminder-processing logic —
// deliberately decoupled from whichever scheduler calls it (Railway Cron via
// the HTTP route in app/api/cron/process-reminders, a test, a manual run,
// etc.), per BACKEND_BUILD_PLAN.md §8.
export async function processReminders(now: Date = new Date()): Promise<ProcessRemindersResult> {
  const today = now.toISOString().slice(0, 10)
  const due = await prisma.reminder.findMany({
    where: { status: 'scheduled', scheduledFor: { lte: today } },
    include: { targets: { select: { tenantId: true } } },
  })

  let sent = 0
  let failed = 0

  for (const reminder of due) {
    // Atomic claim so a concurrent/restarted run can't send the same reminder twice.
    const claim = await prisma.reminder.updateMany({
      where: { id: reminder.id, status: 'scheduled' },
      data: { status: 'sent' },
    })
    if (claim.count === 0) continue

    try {
      const date = now.toISOString().slice(0, 10)
      const tenants =
        reminder.target === 'everyone'
          ? await prisma.user.findMany({ where: { role: 'tenant' }, select: { id: true, email: true } })
          : await prisma.user.findMany({
              where: { id: { in: reminder.targets.map(({ tenantId }) => tenantId) } },
              select: { id: true, email: true },
            })

      await prisma.$transaction([
        prisma.notification.createMany({
          data: tenants.map((tenant) => ({
          audience: 'tenant',
          recipientId: tenant.id,
          type: 'reminder',
          title: reminder.title,
          body: reminder.message,
          date,
          read: false,
          })),
        }),
        prisma.notification.create({
          data: {
            audience: 'admin',
            type: 'reminder',
            title: `Reminder sent — ${reminder.title}`,
            body: reminder.targetLabel,
            date,
            read: false,
          },
        }),
      ])

      // Email is decoupled from notification creation — a provider outage
      // must never block the reminder sweep from completing (src/lib/email.ts).
      await Promise.all(
        tenants
          .filter((tenant) => tenant.email)
          .map((tenant) => sendEmail({ to: tenant.email, subject: reminder.title, html: `<p>${reminder.message}</p>` })),
      )

      sent++
    } catch (err) {
      console.error('Failed to send reminder', reminder.id, err)
      await prisma.reminder.update({ where: { id: reminder.id }, data: { status: 'failed' } })
      failed++
    }
  }

  return { sent, failed }
}
