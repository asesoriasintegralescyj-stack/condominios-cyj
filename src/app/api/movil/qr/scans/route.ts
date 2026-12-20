import { NextRequest, NextResponse } from 'next/server'
import { db, withRetry } from '@/lib/db'
import { getMovilProfileFromRequest } from '@/lib/movil-auth'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

/**
 * GET /api/movil/qr/scans
 * Lista las últimas lecturas de QR con la ubicación y la persona que las registró
 * (nombre + código de acceso del perfil móvil).
 * Query: ?limit=40&mine=1
 */
export async function GET(request: NextRequest) {
  const profile = await getMovilProfileFromRequest(request)
  if (!profile) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })

  try {
    const sp = request.nextUrl.searchParams
    const limitRaw = Number(sp.get('limit'))
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.floor(limitRaw), 100) : 40
    const mine = sp.get('mine') === '1' || sp.get('mine') === 'true'

    const where: any = {}
    if (mine) where.profileId = profile.id

    const [scansRaw, total] = await Promise.all([
      withRetry(() =>
        db.movilQrScan.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          take: limit,
        }),
      ),
      withRetry(() => db.movilQrScan.count({ where })),
    ])

    if (scansRaw.length === 0) {
      return NextResponse.json({ scans: [], total })
    }

    const locationIds = [...new Set(scansRaw.map((s) => s.qrLocationId))]
    const profileIds = [...new Set(scansRaw.map((s) => s.profileId).filter((x): x is string => !!x))]

    const [locations, perfiles] = await Promise.all([
      withRetry(() =>
        db.movilQrLocation.findMany({
          where: { id: { in: locationIds } },
          select: { id: true, name: true, location: true, code: true },
        }),
      ),
      profileIds.length > 0
        ? withRetry(() =>
            db.movilProfile.findMany({
              where: { id: { in: profileIds } },
              select: { id: true, name: true, accessCode: true },
            }),
          )
        : Promise.resolve([]),
    ])

    const locMap = new Map(locations.map((l) => [l.id, l]))
    const perfilMap = new Map(perfiles.map((p) => [p.id, p]))

    const scans = scansRaw.map((s) => ({
      ...s,
      location: locMap.get(s.qrLocationId) || null,
      perfil: s.profileId ? perfilMap.get(s.profileId) || null : null,
    }))

    return NextResponse.json({ scans, total })
  } catch (error: any) {
    console.error('[movil/qr/scans] GET error:', error)
    return NextResponse.json({ error: 'Error al cargar los registros QR' }, { status: 500 })
  }
}
