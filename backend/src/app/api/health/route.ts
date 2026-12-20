import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

// Unauthenticated, no CORS/withErrorHandling wrapper — meant for a process
// manager/load balancer (e.g. Railway) to poll, not the browser app.
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`
    return NextResponse.json({ status: 'ok', db: 'connected' })
  } catch {
    return NextResponse.json({ status: 'degraded', db: 'disconnected' }, { status: 503 })
  }
}
