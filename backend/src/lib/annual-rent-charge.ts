import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export type RentBillingFrequency = 'annual' | 'quarterly'

type LeaseForRentCharge = {
  id: string
  tenantId: string
  unitId: string
  startDate: string
  endDate: string
  rentAmount: number
  billingFrequency?: string
}

export type RentChargeDetails = {
  tenantId: string
  unitId: string
  leaseId: string
  period: string
  amount: number
  dueDate: string
  status: 'upcoming' | 'due' | 'overdue'
}

export const ANNUAL_RENT_PERIOD_REGEX = /^\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/
export const RENT_CHARGE_PERIOD_REGEX = ANNUAL_RENT_PERIOD_REGEX

export function isAnnualRentChargePeriod(period: string): boolean {
  return RENT_CHARGE_PERIOD_REGEX.test(period)
}

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date
}

function dateString(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function anniversary(start: Date, monthOffset: number): Date {
  const monthIndex = start.getUTCMonth() + monthOffset
  const year = start.getUTCFullYear() + Math.floor(monthIndex / 12)
  const month = monthIndex % 12
  const lastDayOfMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, Math.min(start.getUTCDate(), lastDayOfMonth)))
}

function addCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function getRentChargeDetails(lease: LeaseForRentCharge, now = new Date()): RentChargeDetails[] {
  const leaseStart = parseDate(lease.startDate)
  const leaseEnd = parseDate(lease.endDate)
  if (!leaseStart || !leaseEnd || leaseEnd < leaseStart) throw new Error(`Lease ${lease.id} has invalid lease dates`)

  const frequency: RentBillingFrequency = lease.billingFrequency === 'quarterly' ? 'quarterly' : 'annual'
  const intervalMonths = frequency === 'quarterly' ? 3 : 12
  const periodCount = frequency === 'quarterly' ? 4 : 1
  const baseQuarter = addCents(lease.rentAmount / 4)
  const today = dateString(now)
  const charges: RentChargeDetails[] = []

  for (let monthOffset = 0; ; monthOffset += intervalMonths) {
    const periodStart = anniversary(leaseStart, monthOffset)
    if (periodStart > leaseEnd) break

    const nextPeriodStart = anniversary(leaseStart, monthOffset + intervalMonths)
    const calculatedEnd = new Date(nextPeriodStart.getTime() - 24 * 60 * 60 * 1000)
    const boundedEnd = calculatedEnd > leaseEnd ? leaseEnd : calculatedEnd
    const dueDate = dateString(periodStart)
    const installmentIndex = Math.floor(monthOffset / 3) % periodCount
    const amount = frequency === 'annual'
      ? addCents(lease.rentAmount)
      : installmentIndex === 3
        ? addCents(lease.rentAmount - baseQuarter * 3)
        : baseQuarter

    charges.push({
      tenantId: lease.tenantId,
      unitId: lease.unitId,
      leaseId: lease.id,
      period: `${dueDate} to ${dateString(boundedEnd)}`,
      amount,
      dueDate,
      status: dueDate > today ? 'upcoming' : dueDate < today ? 'overdue' : 'due',
    })
  }

  return charges
}

export async function createRentChargesForLease(
  lease: LeaseForRentCharge,
  now = new Date(),
  tx: Prisma.TransactionClient = prisma,
) {
  const charges = getRentChargeDetails(lease, now)
  const created = []
  for (const charge of charges) created.push(await tx.rentCharge.create({ data: charge }))
  return created
}

export async function createAnnualRentChargeForLease(
  lease: LeaseForRentCharge,
  now = new Date(),
  tx: Prisma.TransactionClient = prisma,
) {
  const charge = getAnnualRentChargeDetails(lease, now)
  return charge ? tx.rentCharge.create({ data: charge }) : null
}

export async function ensureRentChargesForLease(
  lease: LeaseForRentCharge,
  now = new Date(),
  tx: Prisma.TransactionClient = prisma,
) {
  const charges = getRentChargeDetails(lease, now)
  await tx.rentCharge.createMany({ data: charges, skipDuplicates: true })

  const today = dateString(now)
  await tx.$executeRaw`
    UPDATE "RentCharge"
    SET "status" = CASE
      WHEN "dueDate" < ${today} THEN 'overdue'
      WHEN "dueDate" = ${today} THEN 'due'
      ELSE 'upcoming'
    END
    WHERE "leaseId" = ${lease.id} AND "status" <> 'paid'
  `
}

export function getAnnualRentChargeDetails(lease: LeaseForRentCharge, now = new Date()) {
  const today = dateString(now)
  const leaseEnd = parseDate(lease.endDate)
  if (!leaseEnd || dateString(leaseEnd) < today) return null
  const details = getRentChargeDetails({ ...lease, billingFrequency: 'annual' }, now)
  return details.find((charge) => charge.dueDate <= today && charge.period.split(' to ')[1] >= today) ?? details[0] ?? null
}

export async function ensureAnnualRentChargeForLease(
  lease: LeaseForRentCharge,
  now = new Date(),
  tx: Prisma.TransactionClient = prisma,
) {
  const details = getAnnualRentChargeDetails(lease, now)
  if (!details) return null
  return tx.rentCharge.upsert({
    where: { tenantId_period: { tenantId: details.tenantId, period: details.period } },
    create: details,
    update: {},
  })
}
