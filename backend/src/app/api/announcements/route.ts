import { NextRequest, NextResponse } from 'next/server'
import type { Announcement as AnnouncementRecord } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ApiError } from '@/lib/api-error'
import { escapeHtml, sendEmail } from '@/lib/email'
import { parsePageParams } from '@/lib/list-query'
import { withErrorHandling, requireRole, OPTIONS as corsOptions } from '@/lib/route-handler'

export { corsOptions as OPTIONS }

function toPublicAnnouncement(doc: AnnouncementRecord & { audienceTenants: { tenantId: string }[] }) {
  return {
    id: doc.id,
    title: doc.title,
    body: doc.body,
    audience: doc.audience,
    audienceTenantIds: doc.audienceTenants.map(({ tenantId }) => tenantId),
    createdAt: doc.createdAt.toISOString().slice(0, 10),
    author: doc.author,
  }
}

// Admin-wide view/creation — separate from `GET /tenant/announcements`,
// which is scoped to announcements addressed to the authenticated tenant.
export const GET = withErrorHandling(async (request: NextRequest) => {
  requireRole(request, 'admin')
  const { searchParams } = new URL(request.url)
  const { page, pageSize } = parsePageParams(searchParams)

  const [docs, total] = await Promise.all([
    prisma.announcement.findMany({
      include: { audienceTenants: { select: { tenantId: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.announcement.count(),
  ])

  return NextResponse.json({ data: docs.map(toPublicAnnouncement), total, page, pageSize })
})

const createAnnouncementSchema = z
  .object({
    title: z.string().min(1),
    body: z.string().min(1),
    audience: z.enum(['all', 'selected']),
    audienceTenantIds: z.array(z.string().min(1)).optional(),
  })
  .strict()
  .refine((body) => body.audience !== 'selected' || (body.audienceTenantIds?.length ?? 0) > 0, {
    message: 'audienceTenantIds is required when audience is "selected"',
    path: ['audienceTenantIds'],
  })

export const POST = withErrorHandling(async (request: NextRequest) => {
  const auth = requireRole(request, 'admin')
  const body = await request.json().catch(() => null)
  const parsed = createAnnouncementSchema.safeParse(body)
  if (!parsed.success) throw new ApiError(parsed.error.issues[0]?.message ?? 'Invalid announcement', 400)

  const admin = await prisma.user.findUnique({ where: { id: auth.sub }, select: { name: true } })
  const audienceTenantIds =
    parsed.data.audience === 'selected' ? [...new Set(parsed.data.audienceTenantIds ?? [])] : []
  if (audienceTenantIds.length > 0) {
    const tenantCount = await prisma.user.count({
      where: { id: { in: audienceTenantIds }, role: 'tenant' },
    })
    if (tenantCount !== audienceTenantIds.length) {
      throw new ApiError('One or more selected tenants do not exist', 400)
    }
  }

  const doc = await prisma.announcement.create({
    data: {
      title: parsed.data.title,
      body: parsed.data.body,
      audience: parsed.data.audience,
      author: admin?.name ?? 'Admin',
      audienceTenants: {
        create: audienceTenantIds.map((tenantId) => ({ tenantId })),
      },
    },
  })

  let recipients: { id: string; email: string }[] = []
  try {
    recipients = await prisma.user.findMany({
      where: {
        role: 'tenant',
        status: 'active',
        ...(parsed.data.audience === 'selected' ? { id: { in: audienceTenantIds } } : {}),
      },
      select: { id: true, email: true },
    })
    if (recipients.length) {
      await prisma.notification.createMany({
        data: recipients.map(({ id }) => ({
          audience: 'tenant',
          recipientId: id,
          type: 'announcement',
          title: `New announcement: ${parsed.data.title}`,
          body: parsed.data.body,
          date: new Date().toISOString().slice(0, 10),
        })),
      })
    }
  } catch (error) {
    console.error('Failed to notify tenants about announcement', error)
  }
  try {
    const body = escapeHtml(parsed.data.body).replace(/\r?\n/g, '<br>')
    await Promise.all(recipients.map(({ email }) => sendEmail({
      to: email,
      subject: `Plaza OS announcement: ${parsed.data.title}`,
      html: `<h2>${escapeHtml(parsed.data.title)}</h2><p>${body}</p>`,
    })))
  } catch (error) {
    console.error('Failed to send announcement emails', error)
  }

  return NextResponse.json({ success: true, id: doc.id })
})
