import { NextRequest, NextResponse } from 'next/server'
import type { MaintenanceRequest as MaintenanceRecord } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { escapeHtml, sendEmail } from '@/lib/email'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

function toPublicRequest(doc: MaintenanceRecord) {
  return {
    id: doc.id,
    tenantId: doc.tenantId,
    tenantName: doc.tenantName,
    unitId: doc.unitId ?? undefined,
    unitNumber: doc.unitNumber,
    title: doc.title,
    description: doc.description,
    status: doc.status,
    priority: doc.priority,
    images: (Array.isArray(doc.images) ? doc.images : []).map((image) => {
      if (typeof image === 'object' && image !== null && 'url' in image && typeof image.url === 'string') return image.url
      return ''
    }).filter(Boolean),
    notes: doc.notes ?? '',
    createdAt: doc.createdAt.toISOString().slice(0, 10),
    resolvedAt: doc.resolvedAt ?? null,
  }
}

export const GET = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const doc = await prisma.maintenanceRequest.findUnique({ where: { id } })
  if (!doc) throw new ApiError('Maintenance request not found', 404)
  return NextResponse.json(toPublicRequest(doc))
})

// Status/priority transitions are admin-only by construction here — tenants
// only have `GET`/`POST` on their own requests (`/tenant/maintenance`), never
// a PATCH — see BACKEND_BUILD_PLAN.md §5.
const updateMaintenanceSchema = z
  .object({
    status: z.enum(['open', 'in_progress', 'resolved']).optional(),
    priority: z.enum(['low', 'medium', 'high']).optional(),
    notes: z.string().optional(),
    resolvedAt: z.string().nullable().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'No fields to update' })

export const PATCH = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const body = await request.json().catch(() => null)
  const parsed = updateMaintenanceSchema.safeParse(body)
  if (!parsed.success) throw new ApiError('Invalid maintenance update', 400)

  const doc = await prisma.maintenanceRequest.findUnique({ where: { id } })
  if (!doc) throw new ApiError('Maintenance request not found', 404)

  const nextStatus = parsed.data.status ?? doc.status
  const resolvedAt = parsed.data.resolvedAt !== undefined
    ? parsed.data.resolvedAt
    : nextStatus === 'resolved' && !doc.resolvedAt
      ? new Date().toISOString().slice(0, 10)
      : doc.resolvedAt
  const updated = await prisma.maintenanceRequest.update({
    where: { id },
    data: { ...parsed.data, status: nextStatus, resolvedAt },
  })

  if (nextStatus !== doc.status) {
    try {
      await prisma.notification.create({
        data: {
          audience: 'tenant',
          recipientId: doc.tenantId,
          type: 'maintenance',
          title: 'Maintenance request updated',
          body: `Your request “${doc.title}” is now ${nextStatus.replace('_', ' ')}.`,
          date: new Date().toISOString().slice(0, 10),
        },
      })
    } catch (error) {
      console.error('Failed to create maintenance status notification', error)
    }
    try {
      const tenant = await prisma.user.findUnique({
        where: { id: doc.tenantId },
        select: { email: true },
      })
      if (tenant?.email) {
        await sendEmail({
          to: tenant.email,
          subject: `Maintenance request update: ${doc.title}`,
          html: `<p>Your maintenance request <strong>${escapeHtml(doc.title)}</strong> is now <strong>${escapeHtml(nextStatus.replace('_', ' '))}</strong>.</p>`,
        })
      }
    } catch (error) {
      console.error('Failed to send maintenance status email', error)
    }
  }

  return NextResponse.json(toPublicRequest(updated))
})

export const DELETE = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const deletion = await prisma.maintenanceRequest.deleteMany({ where: { id, status: 'open' } })
  if (deletion.count === 0) {
    const exists = await prisma.maintenanceRequest.findUnique({ where: { id }, select: { id: true } })
    if (!exists) throw new ApiError('Maintenance request not found', 404)
    throw new ApiError('Only open maintenance requests can be deleted; keep in-progress and resolved requests as history', 409)
  }
  return NextResponse.json({ success: true })
})
