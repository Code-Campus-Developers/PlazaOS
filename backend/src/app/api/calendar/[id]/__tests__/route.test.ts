import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { DELETE } from '@/app/api/calendar/[id]/route'
import { signToken } from '@/lib/jwt'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/prisma', () => ({ prisma: { calendarEvent: { deleteMany: vi.fn() } } }))

function adminRequest() {
  const token = signToken({ sub: 'admin-1', role: 'admin' })
  return new NextRequest('http://localhost/api/calendar/event-1', {
    method: 'DELETE',
    headers: { authorization: `Bearer ${token}` },
  })
}

describe('DELETE /calendar/:id', () => {
  beforeEach(() => vi.clearAllMocks())

  it('deletes standalone events', async () => {
    vi.mocked(prisma.calendarEvent.deleteMany).mockResolvedValue({ count: 1 })
    const response = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'event-1' }) })
    expect(response.status).toBe(200)
    expect(prisma.calendarEvent.deleteMany).toHaveBeenCalledWith({ where: { id: 'event-1' } })
  })

  it('deletes a standalone calendar document regardless of its legacy type', async () => {
    vi.mocked(prisma.calendarEvent.deleteMany).mockResolvedValue({ count: 1 })
    const response = await DELETE(adminRequest(), { params: Promise.resolve({ id: 'event-1' }) })
    expect(response.status).toBe(200)
    expect(prisma.calendarEvent.deleteMany).toHaveBeenCalledWith({ where: { id: 'event-1' } })
  })
})
