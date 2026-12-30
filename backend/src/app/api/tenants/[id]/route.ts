import { NextRequest, NextResponse } from 'next/server'
import type { User as UserRecord, Lease as LeaseRecord } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ANNUAL_RENT_PERIOD_REGEX } from '@/lib/annual-rent-charge'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const DELETE = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const user = await prisma.user.findFirst({ where: { id, role: 'tenant' }, select: { id: true, archivedAt: true } })
  if (!user) throw new ApiError('Tenant not found', 404)
  if (user.archivedAt) throw new ApiError('Tenant is already archived', 409)

  const archivedAt = new Date()
  await prisma.$transaction(async (tx) => {
    await tx.accountInvitation.updateMany({ where: { userId: user.id, used: false }, data: { used: true } })
    await tx.passwordResetToken.updateMany({ where: { userId: user.id, used: false }, data: { used: true } })
    await tx.lease.updateMany({ where: { tenantId: user.id, status: 'active' }, data: { status: 'ended' } })
    await tx.unit.updateMany({
      where: { tenantId: user.id, status: 'occupied' },
      data: { tenantId: null, tenantName: null, status: 'vacant' },
    })
    await tx.unit.updateMany({
      where: { tenantId: user.id, status: { not: 'occupied' } },
      data: { tenantId: null, tenantName: null },
    })
    await tx.user.update({
      where: { id: user.id },
      data: { status: 'inactive', unitId: null, archivedAt },
    })
  })

  return NextResponse.json({ success: true, archivedAt: archivedAt.toISOString() })
})

function deriveRentStatus(charges: { status: string }[]): 'paid' | 'due' | 'overdue' {
  if (charges.some((charge) => charge.status === 'overdue')) return 'overdue'
  if (charges.some((charge) => charge.status === 'due')) return 'due'
  return 'paid'
}

function toPublicTenant(user: UserRecord, lease: LeaseRecord | null, rentStatus: 'paid' | 'due' | 'overdue') {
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

async function loadTenant(id: string) {
  const user = await prisma.user.findFirst({ where: { id, role: 'tenant' } })
  if (!user) return null
  const [lease, charges] = await Promise.all([
    prisma.lease.findFirst({
      where: user.archivedAt ? { tenantId: user.id } : { tenantId: user.id, status: 'active' },
      orderBy: { startDate: 'desc' },
    }),
    prisma.rentCharge.findMany({
      where: {
        tenantId: user.id,
        status: { in: ['due', 'overdue'] },
        period: { contains: ' to ' },
      },
    }),
  ])
  return {
    user,
    lease,
    rentStatus: deriveRentStatus(
      charges.filter((charge) => ANNUAL_RENT_PERIOD_REGEX.test(charge.period)).map(({ status }) => ({ status })),
    ),
  }
}

export const GET = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const found = await loadTenant(id)
  if (!found) throw new ApiError('Tenant not found', 404)
  return NextResponse.json(toPublicTenant(found.user, found.lease, found.rentStatus))
})

// `rentStatus` is intentionally NOT accepted here: it's derived from the
// tenant's real `RentCharge` records (see GET above), so it can only change
// as a side effect of an actual settled `Payment` (see `POST /payments`) —
// never a raw admin field edit. This is a deliberate deviation from
// BACKEND_BUILD_PLAN.md §3.2's original table (which listed `rentStatus` as
// tenant-PATCHable) to preserve the "a payment marks only its linked rent
// charge paid" invariant established for `POST /payments`. `leaseEnd`/
// `monthlyRent` update the tenant's current active `Lease`, not `User`
// (which has no lease fields at all).
const updateTenantSchema = z
  .object({
    leaseEnd: z.string().min(1).optional(),
    monthlyRent: z.number().positive().optional(),
    status: z.enum(['active', 'inactive']).optional(),
    accountStatus: z.enum(['temporary', 'active']).optional(),
    mustChangePassword: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'No fields to update' })

export const PATCH = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const body = await request.json().catch(() => null)
  const parsed = updateTenantSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('Invalid tenant update', 400)

  // Deactivate/reactivate is a frequent, single-field action. Keep it to one
  // conditional database write instead of loading the lease and rent ledger
  // just to return fields the caller already has.
  if (Object.keys(parsed.data).length === 1 && parsed.data.status !== undefined) {
    const changed = await prisma.user.updateMany({
      where: { id, role: 'tenant', archivedAt: null },
      data: { status: parsed.data.status },
    })
    if (changed.count !== 1) {
      const existing = await prisma.user.findFirst({ where: { id, role: 'tenant' }, select: { archivedAt: true } })
      if (!existing) throw new ApiError('Tenant not found', 404)
      throw new ApiError('Restore this archived tenant before changing account status', 409)
    }
    return NextResponse.json({ id, status: parsed.data.status })
  }

  const found = await loadTenant(id)
  if (!found) throw new ApiError('Tenant not found', 404)
  if (found.user.archivedAt) throw new ApiError('Restore this archived tenant before editing it', 409)

  if (parsed.data.accountStatus !== undefined) {
    // An account with no password can only ever be waiting for setup: the
    // login route rejects accounts without a passwordHash, and an invitation
    // can only be redeemed while the account is 'pending'. Marking such an
    // account 'active' or 'temporary' would leave the tenant unable to sign
    // in *and* their outstanding invitation unredeemable — a one-way door
    // with no way back for the tenant.
    if (!found.user.passwordHash) {
      throw new ApiError(
        'This tenant has not set up a password yet. Send a setup invitation first.',
        409,
      )
    }
  }

  let updatedUser = found.user
  let updatedLease = found.lease
  if (parsed.data.leaseEnd !== undefined || parsed.data.monthlyRent !== undefined) {
    if (!found.lease) throw new ApiError('This tenant has no active lease to update', 409)
  }

  await prisma.$transaction(async (tx) => {
    const userData = {
      ...(parsed.data.accountStatus !== undefined && { accountStatus: parsed.data.accountStatus }),
      ...(parsed.data.status !== undefined && { status: parsed.data.status }),
      ...(parsed.data.mustChangePassword !== undefined && { mustChangePassword: parsed.data.mustChangePassword }),
    }
    if (Object.keys(userData).length > 0) {
      updatedUser = await tx.user.update({ where: { id: found.user.id }, data: userData })
    }
    if (found.lease && (parsed.data.leaseEnd !== undefined || parsed.data.monthlyRent !== undefined)) {
      updatedLease = await tx.lease.update({
        where: { id: found.lease.id },
        data: {
          ...(parsed.data.leaseEnd !== undefined && { endDate: parsed.data.leaseEnd }),
          ...(parsed.data.monthlyRent !== undefined && { rentAmount: parsed.data.monthlyRent }),
        },
      })
    }
  })

  return NextResponse.json(toPublicTenant(updatedUser, updatedLease, found.rentStatus))
})
