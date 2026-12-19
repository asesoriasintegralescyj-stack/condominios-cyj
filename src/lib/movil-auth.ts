import { createHmac, timingSafeEqual } from 'crypto'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'

const TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days

function getSecret(): string {
  const secret = process.env.ENCRYPTION_KEY || process.env.NEXTAUTH_SECRET
  if (!secret) {
    if (process.env.NODE_ENV === 'production') throw new Error('ENCRYPTION_KEY/NEXTAUTH_SECRET requerida')
    return 'dev-only-mobile-secret'
  }
  return secret
}

function b64url(input: string | Buffer): string {
  const b = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8')
  return b.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function sign(data: string): string {
  return b64url(createHmac('sha256', getSecret()).update(data).digest())
}

export function createMovilToken(profileId: string): { token: string; expira: string } {
  const exp = Date.now() + TTL_MS
  const payload = b64url(JSON.stringify({ pid: profileId, exp }))
  const token = `${payload}.${sign(payload)}`
  return { token, expira: new Date(exp).toISOString() }
}

export function verifyMovilToken(token: string | null | undefined): { pid: string } | null {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [payload, sig] = parts
  const expected = sign(payload)
  try {
    const a = Buffer.from(sig)
    const b = Buffer.from(expected)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  } catch {
    return null
  }
  try {
    const data = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
    if (!data?.pid || typeof data.pid !== 'string') return null
    if (typeof data.exp !== 'number' || Date.now() > data.exp) return null
    return { pid: data.pid }
  } catch {
    return null
  }
}

export function getMovilTokenFromRequest(request: NextRequest): string | null {
  const auth = request.headers.get('authorization') || ''
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim() || null
  const cookie = request.cookies.get('movil_token')?.value
  return cookie || null
}

export type MovilProfileSafe = {
  id: string
  name: string
  accessCode: string | null
  color: string | null
  icon: string | null
  workAreaIds: string[]
  permissions: string[]
  personalId: string | null
  userId: string | null
}

export async function getMovilProfileFromRequest(request: NextRequest): Promise<MovilProfileSafe | null> {
  const token = getMovilTokenFromRequest(request)
  const payload = verifyMovilToken(token)
  if (!payload) return null
  const profile = await db.movilProfile.findUnique({
    where: { id: payload.pid },
    select: {
      id: true, name: true, accessCode: true, color: true, icon: true,
      workAreaIds: true, permissions: true, personalId: true, userId: true,
    }
  })
  return profile as MovilProfileSafe | null
}
