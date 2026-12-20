import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { ANNUAL_RENT_PERIOD_REGEX } from '@/lib/annual-rent-charge'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

// Rent-due and lease-renewal dates are derived from `RentCharge`/`Lease` here
// rather than duplicated into standalone `CalendarEvent` documents — only
// genuinely standalone events (no other source of truth) get their own
// `CalendarEvent` doc. See BACKEND_BUILD_PLAN.md §1 (`CalendarEvent` model).
export const GET = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'tenant')

  const [events, rentCharges, leases, reminders] = await Promise.all([
    prisma.calendarEvent.findMany({ where: { OR: [{ tenantId: auth.sub }, { tenantId: null }] } }),
    prisma.rentCharge.findMany({
      where: { tenantId: auth.sub, status: { not: 'paid' }, period: { contains: ' to ' } },
    }),
    prisma.lease.findMany({ where: { tenantId: auth.sub, status: 'active' } }),
    prisma.reminder.findMany({
      where: {
        status: 'scheduled',
        OR: [{ target: 'everyone' }, { targets: { some: { tenantId: auth.sub } } }],
      },
    }),
  ])

  const annualCharges = rentCharges.filter((charge) => ANNUAL_RENT_PERIOD_REGEX.test(charge.period))
  const items = [
    ...events.map((doc) => ({ id: doc.id, title: doc.title, date: doc.date, type: doc.type })),
    ...annualCharges.map((doc) => ({ id: `rent-charge:${doc.id}`, title: 'Rent due', date: doc.dueDate, type: 'rent_due' as const })),
    ...leases.map((doc) => ({ id: `lease:${doc.id}`, title: 'Lease renewal', date: doc.endDate, type: 'lease_renewal' as const })),
    ...reminders.map((doc) => ({ id: `reminder:${doc.id}`, title: doc.title, date: doc.scheduledFor, type: 'reminder' as const })),
  ]
  items.sort((a, b) => a.date.localeCompare(b.date))

  return NextResponse.json(items)
})
