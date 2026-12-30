import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ANNUAL_RENT_PERIOD_REGEX } from '@/lib/annual-rent-charge'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
})

const reportQuerySchema = z.object({
  from: dateSchema,
  to: dateSchema,
}).refine(({ from, to }) => from <= to, { message: 'The start date must be on or before the end date' })

const PAYMENT_STATUSES = ['paid', 'pending', 'failed', 'refunded'] as const
const PAYMENT_METHODS = ['gateway', 'cash', 'bank_transfer', 'check'] as const
const MAINTENANCE_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const

export const GET = withErrorHandling(async (request: NextRequest) => {
  requireRole(request, 'admin')
  const parsed = reportQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) throw new ApiError(parsed.error.issues[0]?.message ?? 'Invalid report date range', 400)
  const { from, to } = parsed.data
  const endExclusive = new Date(`${to}T00:00:00.000Z`)
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1)

  const today = new Date().toISOString().slice(0, 10)
  const [totalUnits, occupiedUnits, vacantUnits, totalTenants, activeTenants, paymentGroups, paymentMethodGroups, maintenanceGroups, maintenancePriorityGroups, billedCharges, outstandingCharges] =
    await Promise.all([
      prisma.unit.count(),
      prisma.unit.count({ where: { status: 'occupied' } }),
      prisma.unit.count({ where: { status: 'vacant' } }),
      prisma.user.count({ where: { role: 'tenant', archivedAt: null } }),
      prisma.user.count({ where: { role: 'tenant', status: 'active', archivedAt: null } }),
      prisma.payment.groupBy({
        by: ['status'],
        where: { date: { gte: from, lte: to } },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      prisma.payment.groupBy({
        by: ['method'],
        where: { date: { gte: from, lte: to }, status: 'paid' },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      prisma.maintenanceRequest.groupBy({
        by: ['status'],
        where: { createdAt: { gte: new Date(`${from}T00:00:00.000Z`), lt: endExclusive } },
        _count: { _all: true },
      }),
      prisma.maintenanceRequest.groupBy({
        by: ['priority'],
        where: { createdAt: { gte: new Date(`${from}T00:00:00.000Z`), lt: endExclusive } },
        _count: { _all: true },
      }),
      prisma.rentCharge.findMany({
        where: { dueDate: { gte: from, lte: to }, period: { contains: ' to ' } },
        select: { amount: true, period: true },
      }),
      prisma.rentCharge.findMany({
        where: { dueDate: { lte: today }, period: { contains: ' to ' } },
        select: { amount: true, period: true, payments: { where: { status: 'paid' }, select: { amount: true } } },
      }),
    ])

  const payments = Object.fromEntries(PAYMENT_STATUSES.map((status) => {
    const group = paymentGroups.find((item) => item.status === status)
    return [status, { count: group?._count._all ?? 0, amount: group?._sum.amount ?? 0 }]
  }))
  const maintenance = { open: 0, inProgress: 0, resolved: 0 }
  for (const group of maintenanceGroups) {
    if (group.status === 'open') maintenance.open = group._count._all
    if (group.status === 'in_progress') maintenance.inProgress = group._count._all
    if (group.status === 'resolved') maintenance.resolved = group._count._all
  }
  const paymentMethods = Object.fromEntries(PAYMENT_METHODS.map((method) => {
    const group = paymentMethodGroups.find((item) => item.method === method)
    return [method, { count: group?._count._all ?? 0, amount: group?._sum.amount ?? 0 }]
  }))
  const maintenanceByPriority = Object.fromEntries(MAINTENANCE_PRIORITIES.map((priority) => {
    const group = maintenancePriorityGroups.find((item) => item.priority === priority)
    return [priority, group?._count._all ?? 0]
  }))
  const validBilledCharges = billedCharges.filter((charge) => ANNUAL_RENT_PERIOD_REGEX.test(charge.period))
  const validOutstandingCharges = outstandingCharges.filter((charge) => ANNUAL_RENT_PERIOD_REGEX.test(charge.period))
  const outstandingBalances = validOutstandingCharges.map((charge) => Math.max(0, charge.amount - charge.payments.reduce((sum, payment) => sum + payment.amount, 0)))
  const outstandingRent = outstandingBalances.reduce((sum, balance) => sum + balance, 0)

  return NextResponse.json({
    period: { from, to },
    units: { total: totalUnits, occupied: occupiedUnits, vacant: vacantUnits },
    tenants: { total: totalTenants, active: activeTenants },
    payments,
    paymentMethods,
    rent: {
      billedInPeriod: validBilledCharges.reduce((sum, charge) => sum + charge.amount, 0),
      chargesDueInPeriod: validBilledCharges.length,
      outstandingRent,
      outstandingChargeCount: outstandingBalances.filter((balance) => balance > 0.001).length,
    },
    maintenance,
    maintenanceByPriority,
  })
})
