import { NextRequest, NextResponse } from 'next/server'
import { getMovilProfileFromRequest } from '@/lib/movil-auth'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const profile = await getMovilProfileFromRequest(request)
  if (!profile) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
  return NextResponse.json({ perfil: profile })
}
