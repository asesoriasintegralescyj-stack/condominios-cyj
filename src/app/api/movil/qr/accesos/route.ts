import { NextRequest, NextResponse } from 'next/server'
import { db, withRetry } from '@/lib/db'
import { getMovilProfileFromRequest } from '@/lib/movil-auth'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

/**
 * GET /api/movil/qr/accesos
 * Historial de ingresos a la plataforma móvil (login con código):
 * indica qué persona (nombre + código) ingresó y cuándo.
 * Admin/supervisor ve los últimos ingresos de todos; el resto solo los propios.
 * Query: ?limit=20&mine=1
 */
export async function GET(request: NextRequest) {
  const profile = await getMovilProfileFromRequest(request)
  if (!profile) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })

  try {
    const sp = request.nextUrl.searchParams
    const limitRaw = Number(sp.get('limit'))
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.floor(limitRaw), 50) : 20
    const perms = Array.isArray(profile.permissions) ? profile.permissions : []
    const canSeeAll = perms.includes('admin') || perms.includes('supervisor')
    const mine = sp.get('mine') === '1' || sp.get('mine') === 'true'
    const onlyMine = mine || !canSeeAll

    const where: any = {
      action: { in: ['movil_login_ok', 'login_movil'] },
    }
    if (onlyMine) where.profileId = profile.id

    const logs = await withRetry(() =>
      db.movilAuditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: {
          id: true,
          action: true,
          entityName: true,
          changes: true,
          profileId: true,
          createdAt: true,
        },
      }),
    )

    const profileIds = [...new Set(logs.map((l) => l.profileId).filter((x): x is string => !!x))]
    const perfiles = profileIds.length > 0
      ? await withRetry(() =>
          db.movilProfile.findMany({
            where: { id: { in: profileIds } },
            select: { id: true, name: true, accessCode: true },
          }),
        )
      : []
    const perfilMap = new Map(perfiles.map((p) => [p.id, p]))

    const accesos = logs.map((l) => {
      let cambios: any = {}
      try { cambios = JSON.parse(l.changes || '{}') } catch { cambios = {} }
      const perfil = l.profileId ? perfilMap.get(l.profileId) : null
      return {
        id: l.id,
        at: l.createdAt,
        profileId: l.profileId,
        nombre: perfil?.name || l.entityName || cambios.nombre || '—',
        codigo: perfil?.accessCode || cambios.codigo || cambios.code || '',
      }
    })

    return NextResponse.json({ accesos, total: accesos.length, alcance: onlyMine ? 'propio' : 'todos' })
  } catch (error: any) {
    console.error('[movil/qr/accesos] GET error:', error)
    return NextResponse.json({ accesos: [], total: 0, error: 'Error al cargar los ingresos' }, { status: 500 })
  }
}
