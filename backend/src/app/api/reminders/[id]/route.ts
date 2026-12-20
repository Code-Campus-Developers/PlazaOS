import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

export const GET = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const doc = await prisma.reminder.findUnique({ where: { id } })
  if (!doc) throw new ApiError('Reminder not found', 404)

  return NextResponse.json({
    id: doc.id,
    title: doc.title,
    message: doc.message,
    type: doc.type,
    target: doc.target,
    targetLabel: doc.targetLabel,
    scheduledFor: doc.scheduledFor,
    status: doc.status,
  })
})

export const PATCH = withErrorHandling(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  requireRole(request, 'admin')
  const { id } = await params
  const parsed = z.object({ status: z.literal('cancelled') }).strict().safeParse(await request.json().catch(() => null))
  if (!parsed.success) throw new ApiError('Only cancellation is supported for reminders', 400)
  const updated = await prisma.reminder.updateMany({
    where: { id, status: 'scheduled' },
    data: { status: 'cancelled' },
  })
  if (updated.count === 0) {
    const existing = await prisma.reminder.findUnique({ where: { id } })
    if (!existing) throw new ApiError('Reminder not found', 404)
    throw new ApiError('Only scheduled reminders can be cancelled', 409)
  }
  const reminder = await prisma.reminder.findUniqueOrThrow({ where: { id } })

  return NextResponse.json({
    id: reminder.id,
    title: reminder.title,
    message: reminder.message,
    type: reminder.type,
    target: reminder.target,
    targetLabel: reminder.targetLabel,
    scheduledFor: reminder.scheduledFor,
    status: reminder.status,
  })
})
