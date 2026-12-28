import { NextResponse } from 'next/server'

const configuredOrigins = (process.env.CORS_ORIGIN?.trim() || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
const localDevelopmentOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173']
const ALLOWED_ORIGINS = [
  ...new Set([
    ...configuredOrigins,
    ...(process.env.NODE_ENV !== 'production' && configuredOrigins.some((origin) => localDevelopmentOrigins.includes(origin))
      ? localDevelopmentOrigins
      : []),
  ]),
]

function resolveOrigin(requestOrigin: string | null): string {
  if (requestOrigin && ALLOWED_ORIGINS.includes(requestOrigin)) return requestOrigin
  return ALLOWED_ORIGINS[0]
}

export function withCors(response: NextResponse, requestOrigin: string | null): NextResponse {
  response.headers.set('Access-Control-Allow-Origin', resolveOrigin(requestOrigin))
  response.headers.set('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS')
  response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  response.headers.set('Vary', 'Origin')
  return response
}

export function corsPreflight(requestOrigin: string | null): NextResponse {
  return withCors(new NextResponse(null, { status: 204 }), requestOrigin)
}
