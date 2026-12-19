import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getMovilProfileFromRequest } from '@/lib/movil-auth'
import { clearListCache } from '@/lib/list-cache'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

function safeParseFotos(str: string | null): string[] {
  if (!str) return []
  try {
    const parsed = JSON.parse(str)
    if (Array.isArray(parsed)) return parsed
    if (parsed && typeof parsed === 'object') return Object.values(parsed) as string[]
    return []
  } catch {
    const matches = str.match(/"?(data:image\/[^"]+)"?/g)
    if (matches) return matches.map(m => m.replace(/^"|"$/g, ''))
    return []
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const profile = await getMovilProfileFromRequest(request)
  if (!profile) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
  try {
    const { id } = await params
    const incluirFotos = request.nextUrl.searchParams.get('fotos') === 'true'
    const ot = await db.ordenTrabajo.findUnique({
      where: { id },
      select: {
        id: true, otNum: true, titulo: true, tipo: true, prioridad: true, estado: true,
        ubicacion: true, fechaInicio: true, fechaLimite: true, fechaInicioReal: true, fechaFinReal: true,
        progreso: true, descripcion: true, notas: true, fotosAntes: true, fotosDespues: true,
        asignadoId: true, updatedAt: true, createdAt: true,
        asignado: { select: { id: true, nombre: true } },
        propiedad: { select: { id: true, nombre: true } },
        tareas: { select: { id: true, descripcion: true, cantidad: true, estado: true, ok: true, noOk: true, na: true } },
        personalOT: { select: { id: true, nombre: true, tipo: true, horasTrabajadas: true } },
      }
    })
    if (!ot) return NextResponse.json({ error: 'OT no encontrada' }, { status: 404 })

    const fotosAntes = safeParseFotos(ot.fotosAntes)
    const fotosDespues = safeParseFotos(ot.fotosDespues)
    return NextResponse.json({
      ...ot,
      fotosAntes: incluirFotos ? fotosAntes : [],
      fotosDespues: incluirFotos ? fotosDespues : [],
      fotosAntesCount: fotosAntes.length,
      fotosDespuesCount: fotosDespues.length,
    })
  } catch (error: any) {
    console.error('[movil/ots/id] GET error:', error)
    return NextResponse.json({ error: 'Error al cargar OT' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const profile = await getMovilProfileFromRequest(request)
  if (!profile) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
  try {
    const { id } = await params
    const body = await request.json().catch(() => ({}))

    const current = await db.ordenTrabajo.findUnique({
      where: { id },
      select: { id: true, estado: true, estadoAprobacion: true, fechaInicioReal: true, fechaInicio: true, progreso: true }
    })
    if (!current) return NextResponse.json({ error: 'OT no encontrada' }, { status: 404 })

    // Only allow OT-mobile fields (sync OT only)
    const allowedEstados = ['Pendiente', 'En Progreso', 'Completado', 'Cancelado']
    const updateData: any = {}

    if (typeof body.estado === 'string' && allowedEstados.includes(body.estado)) {
      updateData.estado = body.estado
    }
    if (typeof body.notas === 'string') updateData.notas = body.notas
    if (body.progreso !== undefined) {
      const p = Number(body.progreso)
      if (Number.isFinite(p)) updateData.progreso = Math.max(0, Math.min(100, Math.round(p)))
    }

    // Photos: non-empty array => replace; null => clear; empty/undefined => preserve
    if (body.fotosAntes !== undefined) {
      if (Array.isArray(body.fotosAntes) && body.fotosAntes.length > 0) {
        updateData.fotosAntes = JSON.stringify(body.fotosAntes)
      } else if (body.fotosAntes === null) {
        updateData.fotosAntes = null
      }
    }
    if (body.fotosDespues !== undefined) {
      if (Array.isArray(body.fotosDespues) && body.fotosDespues.length > 0) {
        updateData.fotosDespues = JSON.stringify(body.fotosDespues)
      } else if (body.fotosDespues === null) {
        updateData.fotosDespues = null
      }
    }

    // Time tracking (same rules as main API)
    const ahora = new Date()
    const ahoraStr = ahora.toISOString()
    const nextEstado = updateData.estado ?? current.estado

    if (nextEstado === 'En Progreso' && !current.fechaInicioReal) {
      updateData.fechaInicioReal = ahoraStr
    }
    if (nextEstado === 'Completado' && current.estado !== 'Completado') {
      updateData.fechaFinReal = ahoraStr
      const inicio = current.fechaInicioReal ? new Date(current.fechaInicioReal) : (current.fechaInicio ? new Date(current.fechaInicio) : null)
      if (inicio) {
        const diffMs = ahora.getTime() - inicio.getTime()
        updateData.tiempoReal = Math.max(0, Math.round(diffMs / (1000 * 60)))
      }
      updateData.progreso = 100
      if (!current.estadoAprobacion || current.estadoAprobacion === 'Pendiente') {
        updateData.estadoAprobacion = 'Pendiente'
        updateData.fechaSolicitudAprob = ahoraStr
      }
    }
    if (updateData.progreso === 100 && current.progreso < 100 && nextEstado !== 'Completado') {
      updateData.estado = 'Completado'
      updateData.fechaFinReal = ahoraStr
      const inicio = current.fechaInicioReal ? new Date(current.fechaInicioReal) : (current.fechaInicio ? new Date(current.fechaInicio) : null)
      if (inicio) updateData.tiempoReal = Math.max(0, Math.round((ahora.getTime() - inicio.getTime()) / (1000 * 60)))
    }

    // Optional: update tareas state checklist (OT only)
    const tareasUpdates = Array.isArray(body.tareas) ? body.tareas : null

    const updated = await db.$transaction(async (tx) => {
      const ot = await tx.ordenTrabajo.update({
        where: { id },
        data: {
          ...updateData,
          perfilMovilId: profile.id,
        },
        select: {
          id: true, otNum: true, titulo: true, estado: true, progreso: true,
          fechaInicioReal: true, fechaFinReal: true, notas: true, fotosAntes: true, fotosDespues: true, updatedAt: true,
        }
      })

      if (tareasUpdates) {
        for (const t of tareasUpdates) {
          if (!t?.id) continue
          const data: any = {}
          if (typeof t.estado === 'string') data.estado = t.estado
          if (typeof t.ok === 'boolean') data.ok = t.ok
          if (typeof t.noOk === 'boolean') data.noOk = t.noOk
          if (typeof t.na === 'boolean') data.na = t.na
          if (Object.keys(data).length > 0) {
            await tx.oTTarea.updateMany({ where: { id: t.id, otId: id }, data })
          }
        }
      }

      return ot
    }, { timeout: 30000 })

    clearListCache()

    return NextResponse.json({
      ok: true,
      ot: {
        ...updated,
        fotosAntesCount: safeParseFotos(updated.fotosAntes).length,
        fotosDespuesCount: safeParseFotos(updated.fotosDespues).length,
      }
    })
  } catch (error: any) {
    console.error('[movil/ots/id] PATCH error:', error)
    return NextResponse.json({ error: 'Error al guardar OT' }, { status: 500 })
  }
}
