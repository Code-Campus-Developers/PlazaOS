import { NextRequest, NextResponse } from 'next/server'
import type { Unit as UnitRecord } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

function toPublicUnit(doc: UnitRecord) {
  return {
    id: doc.id,
    unitNumber: doc.unitNumber,
    floor: doc.floor,
    sizeSqft: doc.sizeSqft,
    monthlyRent: doc.monthlyRent,
    status: doc.status,
    tenantId: doc.tenantId ?? undefined,
    tenantName: doc.tenantName ?? undefined,
  }
}

export const GET = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const doc = await prisma.unit.findUnique({ where: { id } })
  if (!doc) throw new ApiError('Unit not found', 404)
  return NextResponse.json(toPublicUnit(doc))
})

export const DELETE = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const unit = await prisma.unit.findUnique({ where: { id } })
  if (!unit) throw new ApiError('Unit not found', 404)
  if (unit.status !== 'vacant' || unit.tenantId) {
    throw new ApiError('Only vacant, unassigned units can be deleted', 409)
  }

  const [tenantCount, leaseCount, rentChargeCount, paymentCount, maintenanceCount] = await Promise.all([
    prisma.user.count({ where: { role: 'tenant', unitId: unit.id } }),
    prisma.lease.count({ where: { unitId: unit.id } }),
    prisma.rentCharge.count({ where: { unitId: unit.id } }),
    prisma.payment.count({ where: { unitId: unit.id } }),
    prisma.maintenanceRequest.count({ where: { unitId: unit.id } }),
  ])
  if (tenantCount + leaseCount + rentChargeCount + paymentCount + maintenanceCount > 0) {
    throw new ApiError('This unit has tenant or financial history and cannot be deleted', 409)
  }

  const deletion = await prisma.unit.deleteMany({
    where: {
      id: unit.id,
      status: 'vacant',
      tenantId: null,
    },
  })
  if (deletion.count !== 1) {
    throw new ApiError('This unit is no longer vacant and cannot be deleted', 409)
  }
  return NextResponse.json({ success: true })
})

// `tenantId`/`tenantName` may only be explicitly cleared (set to `null`) here —
// assigning a *new* tenant to a unit must go through the atomic `POST /tenants`
// transaction (unit + user + lease together), never this generic PATCH, so a
// unit can never end up "occupied" without a matching Lease. See
// BACKEND_BUILD_PLAN.md §5 ("a unit cannot be reassigned without an explicit
// unassign step").
const updateUnitSchema = z
  .object({
    floor: z.string().min(1).optional(),
    sizeSqft: z.number().positive().optional(),
    monthlyRent: z.number().positive().optional(),
    status: z.enum(['occupied', 'vacant', 'maintenance']).optional(),
    tenantId: z.null().optional(),
    tenantName: z.null().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'No fields to update' })

export const PATCH = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const body = await request.json().catch(() => null)
  const parsed = updateUnitSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('Invalid unit update', 400)

  const unit = await prisma.unit.findUnique({ where: { id } })
  if (!unit) throw new ApiError('Unit not found', 404)

  const nextStatus = parsed.data.status ?? unit.status
  const clearingTenant = 'tenantId' in parsed.data // explicitly sent as `null`
  if (unit.tenantId && nextStatus !== 'occupied' && !clearingTenant) {
    throw new ApiError('Unassign the tenant before changing this unit to vacant or maintenance', 409)
  }

  const data: {
    floor?: string
    sizeSqft?: number
    monthlyRent?: number
    status?: string
    tenantId?: null
    tenantName?: null
  } = {}
  if (parsed.data.floor !== undefined) data.floor = parsed.data.floor
  if (parsed.data.sizeSqft !== undefined) data.sizeSqft = parsed.data.sizeSqft
  if (parsed.data.monthlyRent !== undefined) data.monthlyRent = parsed.data.monthlyRent
  if (parsed.data.status !== undefined) data.status = parsed.data.status
  if (clearingTenant) {
    data.tenantId = null
    data.tenantName = null
  }
  const updated = await prisma.unit.update({ where: { id: unit.id }, data })

  return NextResponse.json(toPublicUnit(updated))
})
