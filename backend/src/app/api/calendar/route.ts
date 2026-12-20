import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ANNUAL_RENT_PERIOD_REGEX } from '@/lib/annual-rent-charge'
import { ApiError } from '@/lib/api-error'
import { parsePageParams } from '@/lib/list-query'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

interface CalendarItem {
  id: string
  title: string
  type: 'rent_due' | 'lease_renewal' | 'reminder' | 'other'
  date: string
  relatedLabel?: string
  tenantId?: string
}

// Plaza-wide equivalent of `GET /tenant/calendar`: rent-due and lease-renewal
// dates are derived from `RentCharge`/`Lease` rather than duplicated into
// standalone `CalendarEvent` docs (only genuinely standalone events get their
// own doc — see BACKEND_BUILD_PLAN.md §1), but here across every tenant
// rather than just the caller.
export const GET = withErrorHandling(async (request: NextRequest) => {
  requireRole(request, 'admin')
  const { searchParams } = new URL(request.url)
  const search = searchParams.get('search')?.trim().toLowerCase() ?? ''
  const type = searchParams.get('type')
  const dateFrom = searchParams.get('dateFrom') ?? ''
  const dateTo = searchParams.get('dateTo') ?? ''
  const sortDir = searchParams.get('sortDir') === 'desc' ? -1 : 1
  const { page, pageSize } = parsePageParams(searchParams)

  const [events, charges, leases, reminders, units] = await Promise.all([
    prisma.calendarEvent.findMany(),
    prisma.rentCharge.findMany({ where: { status: { not: 'paid' }, period: { contains: ' to ' } } }),
    prisma.lease.findMany({ where: { status: 'active' } }),
    prisma.reminder.findMany({ where: { status: 'scheduled' } }),
    prisma.unit.findMany({ select: { id: true, unitNumber: true } }),
  ])

  const annualCharges = charges.filter((charge) => ANNUAL_RENT_PERIOD_REGEX.test(charge.period))
  const unitNumberById = new Map(units.map((unit) => [unit.id, unit.unitNumber]))
  const tenantIds = Array.from(new Set([...annualCharges, ...leases].map((doc) => doc.tenantId)))
  const tenants = tenantIds.length
    ? await prisma.user.findMany({ where: { id: { in: tenantIds } }, select: { id: true, name: true } })
    : []
  const tenantById = new Map(tenants.map((tenant) => [tenant.id, tenant]))

  let items: CalendarItem[] = [
    ...events.map((doc) => ({
      id: doc.id,
      title: doc.title,
      type: doc.type as CalendarItem['type'],
      date: doc.date,
      relatedLabel: doc.relatedLabel ?? undefined,
    })),
    ...annualCharges.map((doc) => {
      const tenant = tenantById.get(doc.tenantId)
      return {
        id: `rent-charge:${doc.id}`,
        title: tenant ? `Rent due — ${tenant.name}` : 'Rent due',
        type: 'rent_due' as const,
        date: doc.dueDate,
        relatedLabel: unitNumberById.get(doc.unitId),
        tenantId: doc.tenantId,
      }
    }),
    ...leases.map((doc) => {
      const tenant = tenantById.get(doc.tenantId)
      return {
        id: `lease:${doc.id}`,
        title: tenant ? `${tenant.name} lease renewal` : 'Lease renewal',
        type: 'lease_renewal' as const,
        date: doc.endDate,
        relatedLabel: unitNumberById.get(doc.unitId),
        tenantId: doc.tenantId,
      }
    }),
    ...reminders.map((doc) => ({
      id: `reminder:${doc.id}`,
      title: doc.title,
      type: 'reminder' as const,
      date: doc.scheduledFor,
      relatedLabel: doc.targetLabel,
    })),
  ]

  if (search) items = items.filter((item) => item.title.toLowerCase().includes(search))
  if (type && type !== 'all') items = items.filter((item) => item.type === type)
  if (dateFrom) items = items.filter((item) => item.date >= dateFrom)
  if (dateTo) items = items.filter((item) => item.date <= dateTo)

  items.sort((a, b) => (sortDir === 1 ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)))

  const total = items.length
  const start = (page - 1) * pageSize
  return NextResponse.json({ data: items.slice(start, start + pageSize), total, page, pageSize })
})

const createCalendarEventSchema = z
  .object({
    title: z.string().min(1),
    type: z.literal('other'),
    date: z.string().min(1),
    relatedLabel: z.string().optional(),
  })
  .strict()

export const POST = withErrorHandling(async (request: NextRequest) => {
  requireRole(request, 'admin')
  const body = await request.json().catch(() => null)
  const parsed = createCalendarEventSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('title, type, and date are required', 400)

  const doc = await prisma.calendarEvent.create({
    data: {
      title: parsed.data.title,
      type: parsed.data.type,
      date: parsed.data.date,
      relatedLabel: parsed.data.relatedLabel,
    },
  })

  return NextResponse.json({ success: true, id: doc.id })
})
