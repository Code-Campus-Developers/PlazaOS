import { NextRequest, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ANNUAL_RENT_PERIOD_REGEX, createRentChargesForLease } from '@/lib/annual-rent-charge'
import { ApiError } from '@/lib/api-error'
import { parsePageParams } from '@/lib/list-query'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'
import {
  deliverInvitationEmail,
  issueAccountInvitation,
  recordInvitationDelivery,
  revokeInvitation,
} from '@/lib/account-invitation'

export { corsOptions as OPTIONS }

// The `User` model has no lease/rent fields of its own (see BACKEND_BUILD_PLAN.md
// §1/§14). Lease dates and rent amount (exposed under the legacy `monthlyRent`
// field) come from the tenant's most recent active `Lease`; `rentStatus` comes
// from outstanding `RentCharge`s and is never client-settable.
function deriveRentStatus(charges: { status: string }[]): 'paid' | 'due' | 'overdue' {
  if (charges.some((charge) => charge.status === 'overdue')) return 'overdue'
  if (charges.some((charge) => charge.status === 'due')) return 'due'
  return 'paid'
}

function toPublicTenant(
  user: { id: string; name: string; email: string; phone: string | null; unitId: string | null; unitNumber: string | null; status: string; accountStatus: string; mustChangePassword: boolean; archivedAt: Date | null },
  lease: { startDate: string; endDate: string; rentAmount: number; billingFrequency?: string } | null,
  rentStatus: 'paid' | 'due' | 'overdue',
) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    unitId: user.unitId ?? undefined,
    unitNumber: user.unitNumber,
    leaseStart: lease?.startDate,
    leaseEnd: lease?.endDate,
    monthlyRent: lease?.rentAmount,
    billingFrequency: lease?.billingFrequency ?? 'annual',
    rentStatus,
    status: user.status,
    accountStatus: user.accountStatus,
    mustChangePassword: user.mustChangePassword,
    archivedAt: user.archivedAt?.toISOString() ?? null,
  }
}

const TENANT_SORT_FIELDS = ['name', 'unitNumber', 'leaseEnd', 'rentStatus'] as const
const TENANT_STATUS_FILTERS = ['current', 'active', 'inactive', 'archived', 'all'] as const

// §4's list-endpoint contract. Lease/RentCharge data lives in separate
// tables from `User`, so this fetches the (small, per-plaza) matching
// tenant set plus their leases/rent charges and joins/filters/sorts/paginates
// in memory — see BACKEND_BUILD_PLAN.md §4 ("a plaza's data volume doesn't
// need Atlas Search").
export const GET = withErrorHandling(async (request: NextRequest) => {
  requireRole(request, 'admin')
  const { searchParams } = new URL(request.url)
  const search = searchParams.get('search')?.trim() ?? ''
  const rentStatus = searchParams.get('rentStatus')
  const accountStatus = searchParams.get('accountStatus')
  const tenantStatus = searchParams.get('tenantStatus') ?? 'current'
  const sortBy = searchParams.get('sortBy') ?? 'name'
  const sortDir = searchParams.get('sortDir') === 'desc' ? -1 : 1
  const { page, pageSize } = parsePageParams(searchParams)

  if (!TENANT_SORT_FIELDS.includes(sortBy as (typeof TENANT_SORT_FIELDS)[number])) {
    throw new ApiError(`Invalid sortBy: ${sortBy}`, 400)
  }
  if (!TENANT_STATUS_FILTERS.includes(tenantStatus as (typeof TENANT_STATUS_FILTERS)[number])) {
    throw new ApiError('Invalid tenantStatus filter', 400)
  }

  const userFilter: Prisma.UserWhereInput = { role: 'tenant' }
  if (tenantStatus === 'current') userFilter.archivedAt = null
  if (tenantStatus === 'active' || tenantStatus === 'inactive') {
    userFilter.archivedAt = null
    userFilter.status = tenantStatus
  }
  if (tenantStatus === 'archived') userFilter.archivedAt = { not: null }
  if (search) {
    userFilter.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
    ]
  }
  if (accountStatus && accountStatus !== 'all') userFilter.accountStatus = accountStatus

  const users = await prisma.user.findMany({ where: userFilter })
  const userIds = users.map((user) => user.id)

  const [leases, charges] = await Promise.all([
    prisma.lease.findMany({
      where: { tenantId: { in: userIds }, status: { in: ['active', 'ended'] } },
      orderBy: [{ status: 'asc' }, { startDate: 'desc' }],
    }),
    prisma.rentCharge.findMany({
      where: {
        tenantId: { in: userIds },
        status: { in: ['due', 'overdue'] },
        period: { contains: ' to ' },
      },
    }),
  ])

  const leaseByTenant = new Map<string, (typeof leases)[number]>()
  for (const lease of leases) {
    const key = lease.tenantId
    if (!leaseByTenant.has(key)) leaseByTenant.set(key, lease)
  }
  const chargesByTenant = new Map<string, { status: string }[]>()
  for (const charge of charges.filter((item) => ANNUAL_RENT_PERIOD_REGEX.test(item.period))) {
    const key = charge.tenantId
    const list = chargesByTenant.get(key) ?? []
    list.push({ status: charge.status })
    chargesByTenant.set(key, list)
  }

  let tenants = users.map((user) => {
    const key = user.id
    const derivedRentStatus = deriveRentStatus(chargesByTenant.get(key) ?? [])
    return toPublicTenant(user, leaseByTenant.get(key) ?? null, derivedRentStatus)
  })

  if (rentStatus && rentStatus !== 'all') {
    tenants = tenants.filter((tenant) => rentStatus === 'outstanding'
      ? tenant.rentStatus === 'due' || tenant.rentStatus === 'overdue'
      : tenant.rentStatus === rentStatus)
  }

  tenants.sort((a, b) => {
    let comparison = 0
    switch (sortBy) {
      case 'unitNumber':
        comparison = (a.unitNumber ?? '').localeCompare(b.unitNumber ?? '', undefined, { numeric: true })
        break
      case 'leaseEnd':
        comparison = (a.leaseEnd ?? '').localeCompare(b.leaseEnd ?? '')
        break
      case 'rentStatus':
        comparison = a.rentStatus.localeCompare(b.rentStatus)
        break
      default:
        comparison = a.name.localeCompare(b.name)
    }
    return sortDir === 1 ? comparison : -comparison
  })

  const total = tenants.length
  const start = (page - 1) * pageSize
  return NextResponse.json({ data: tenants.slice(start, start + pageSize), total, page, pageSize })
})

const createTenantSchema = z
  .object({
    name: z.string().min(1),
    email: z.string().email(),
    phone: z.string().min(1),
    unitId: z.string().min(1),
    leaseStart: z.string().min(1),
    leaseEnd: z.string().min(1),
    monthlyRent: z.number().positive(),
    billingFrequency: z.enum(['annual', 'quarterly']).default('annual'),
  })
  .strict()

// Day-of-month a lease's rent is due, derived from its start date (Lease.rentDueDay
// is capped at 1-28 so it stays valid across every month, per BACKEND_BUILD_PLAN.md §1).
function rentDueDayFrom(leaseStart: string): number {
  const day = Number(leaseStart.slice(8, 10))
  return Number.isFinite(day) && day >= 1 ? Math.min(day, 28) : 1
}

// Tenant creation + unit assignment + lease creation must never partially
// succeed (e.g. a tenant created but the unit left vacant, or a unit marked
// occupied with no lease) — see BACKEND_BUILD_PLAN.md §5/§14. This requires a
// PostgreSQL transaction guarantees keep this write atomic.
export const POST = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'admin')
  const body = await request.json().catch(() => null)
  const parsed = createTenantSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('name, email, phone, unitId, leaseStart, leaseEnd, and yearly rent are required', 400)

  const email = parsed.data.email.toLowerCase()

  let created: {
        tenantId: string
        unitId: string
        unitNumber: string
        leaseId: string
        name: string
        rawToken: string
        invitationId: string
        expiresAt: Date
      }

  try {
    created = await prisma.$transaction(async (tx) => {
      const unit = await tx.unit.findUnique({ where: { id: parsed.data.unitId } })
      if (!unit) throw new ApiError('Unit not found', 404)
      if (unit.status !== 'vacant') throw new ApiError('Unit is not vacant', 409)

      const existing = await tx.user.findUnique({ where: { email } })
      if (existing) throw new ApiError('A user with this email already exists', 409)

      // The tenant is created WITHOUT a password: they choose their own via
      // the invitation link. There is no temp password, and no password is
      // ever known to the administrator.
      const tenant = await tx.user.create({
        data: {
            name: parsed.data.name,
            email,
            role: 'tenant',
            phone: parsed.data.phone,
            unitId: unit.id,
            unitNumber: unit.unitNumber,
            status: 'active',
            accountStatus: 'pending',
            mustChangePassword: true,
        },
      })

      const assigned = await tx.unit.updateMany({
        where: { id: unit.id, status: 'vacant', tenantId: null },
        data: { status: 'occupied', tenantId: tenant.id, tenantName: tenant.name },
      })
      if (assigned.count !== 1) throw new ApiError('Unit is no longer vacant', 409)

      // A new Lease is always created, never overwriting a prior one — lease
      // history is preserved per tenant/unit (see BACKEND_BUILD_PLAN.md §14).
      const lease = await tx.lease.create({
        data: {
            tenantId: tenant.id,
            unitId: unit.id,
            startDate: parsed.data.leaseStart,
            endDate: parsed.data.leaseEnd,
            rentAmount: parsed.data.monthlyRent,
            billingFrequency: parsed.data.billingFrequency,
            rentDueDay: rentDueDayFrom(parsed.data.leaseStart),
            status: 'active',
        },
      })
      await createRentChargesForLease(lease, new Date(), tx)

      const invitation = await issueAccountInvitation(tenant.id, auth.sub, tx)

      return {
        tenantId: tenant.id,
        unitId: unit.id,
        unitNumber: unit.unitNumber,
        leaseId: lease.id,
        name: tenant.name,
        rawToken: invitation.rawToken,
        invitationId: invitation.invitationId,
        expiresAt: invitation.expiresAt,
      }
    })
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      throw new ApiError('A user with this email already exists', 409)
    }
    throw error
  }

  // The email goes out after the transaction commits — network I/O must never
  // happen inside a transaction. The raw token is used here and then dropped;
  // it is never persisted, logged, or returned to the administrator.
  const delivery = await deliverInvitationEmail({
    to: email,
    name: created.name,
    rawToken: created.rawToken,
  })
  await recordInvitationDelivery(created.invitationId, delivery)

  if (delivery.status !== 'sent') {
    // The email never went out, so nobody holds a working token. Revoke it
    // and leave the account pending: the tenant still cannot log in, and the
    // administrator can send a new invitation. Reporting this honestly is
    // required — claiming "invitation sent" here would strand the tenant.
    await revokeInvitation(created.invitationId)
  }

  return NextResponse.json({
    success: true,
    id: created.tenantId,
    name: created.name,
    email,
    unitId: created.unitId,
    unitNumber: created.unitNumber,
    leaseId: created.leaseId,
    invitation: {
      delivered: delivery.status === 'sent',
      status: delivery.status,
      expiresAt: created.expiresAt.toISOString(),
    },
  })
})
