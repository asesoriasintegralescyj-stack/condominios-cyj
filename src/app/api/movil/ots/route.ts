import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getMovilProfileFromRequest } from '@/lib/movil-auth'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function GET(request: NextRequest) {
  const profile = await getMovilProfileFromRequest(request)
  if (!profile) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })

  try {
    const sp = request.nextUrl.searchParams
    const estado = sp.get('estado') || ''
    const search = (sp.get('search') || '').trim()
    const limitRaw = Number(sp.get('limit'))
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.floor(limitRaw), 200) : 100

    const where: any = {}
    if (estado && estado !== 'all') where.estado = estado
    if (search) {
      where.OR = [
        { otNum: { contains: search, mode: 'insensitive' } },
        { titulo: { contains: search, mode: 'insensitive' } },
        { ubicacion: { contains: search, mode: 'insensitive' } },
      ]
    }

    const ots = await db.ordenTrabajo.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        otNum: true,
        titulo: true,
        tipo: true,
        prioridad: true,
        estado: true,
        ubicacion: true,
        fechaInicio: true,
        fechaLimite: true,
        fechaInicioReal: true,
        fechaFinReal: true,
        progreso: true,
        descripcion: true,
        notas: true,
        fotosAntes: true,
        fotosDespues: true,
        asignadoId: true,
        asignado: { select: { id: true, nombre: true } },
        propiedad: { select: { id: true, nombre: true } },
        updatedAt: true,
        createdAt: true,
      },
    })

    const data = ots.map((o: any) => {
      let fa = 0; let fd = 0
      try { const a = o.fotosAntes ? JSON.parse(o.fotosAntes) : []; fa = Array.isArray(a) ? a.length : 0 } catch { fa = o.fotosAntes ? 1 : 0 }
      try { const a = o.fotosDespues ? JSON.parse(o.fotosDespues) : []; fd = Array.isArray(a) ? a.length : 0 } catch { fd = o.fotosDespues ? 1 : 0 }
      return {
        id: o.id,
        otNum: o.otNum,
        titulo: o.titulo,
        tipo: o.tipo,
        prioridad: o.prioridad,
        estado: o.estado,
        ubicacion: o.ubicacion,
        fechaInicio: o.fechaInicio,
        fechaLimite: o.fechaLimite,
        fechaInicioReal: o.fechaInicioReal,
        fechaFinReal: o.fechaFinReal,
        progreso: o.progreso,
        descripcion: o.descripcion,
        notas: o.notas,
        asignadoId: o.asignadoId,
        asignado: o.asignado,
        propiedad: o.propiedad,
        fotosAntesCount: fa,
        fotosDespuesCount: fd,
        updatedAt: o.updatedAt,
        createdAt: o.createdAt,
      }
    })

    return NextResponse.json({ ots: data, perfil: { id: profile.id, name: profile.name } })
  } catch (error: any) {
    console.error('[movil/ots] GET error:', error)
    return NextResponse.json({ error: 'Error al cargar OTs' }, { status: 500 })
  }
}
