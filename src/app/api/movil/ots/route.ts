import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getMovilProfileFromRequest } from '@/lib/movil-auth'
import { clearListCache } from '@/lib/list-cache'
import { generarCorrelativoDB } from '@/lib/utils'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const TIPOS = ['Correctivo', 'Preventivo', 'Mejora', 'Emergencia']
const PRIORIDADES = ['Urgente', 'Alta', 'Media', 'Baja']

function parseFotosCount(str: string | null): number {
  if (!str) return 0
  try {
    const a = JSON.parse(str)
    return Array.isArray(a) ? a.length : 0
  } catch {
    return 1
  }
}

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

export async function POST(request: NextRequest) {
  const profile = await getMovilProfileFromRequest(request)
  if (!profile) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })

  const perms = Array.isArray(profile.permissions) ? profile.permissions : []
  if (!perms.includes('create') && !perms.includes('admin')) {
    return NextResponse.json({ error: 'Sin permiso para crear OT' }, { status: 403 })
  }

  try {
    const body = await request.json().catch(() => ({}))

    const titulo = String(body?.titulo || '').trim()
    if (!titulo) return NextResponse.json({ error: 'El título es requerido' }, { status: 400 })

    const clientIdem = body?._clientIdempotency ? String(body._clientIdempotency).slice(0, 80) : null

    // Idempotencia: evita duplicados si el celular reintenta el envío
    if (clientIdem) {
      const tokenTag = `[MOVIL:${clientIdem}]`
      const existing = await db.ordenTrabajo.findFirst({
        where: { notas: { contains: tokenTag } },
        select: { id: true, otNum: true, titulo: true },
      })
      if (existing) {
        return NextResponse.json({ ok: true, ot: existing, _duplicate: true })
      }
    }

    const tipo = TIPOS.includes(String(body?.tipo)) ? String(body.tipo) : 'Correctivo'
    const prioridad = PRIORIDADES.includes(String(body?.prioridad)) ? String(body.prioridad) : 'Media'
    const ubicacion = String(body?.ubicacion || '').trim() || null
    const descripcion = String(body?.descripcion || '').trim() || null
    const notasUsuario = String(body?.notas || '').trim()
    const notas = [clientIdem ? `[MOVIL:${clientIdem}]` : '', notasUsuario].filter(Boolean).join(' ') || null

    // FK: propiedad (validar existencia)
    let propiedadId: string | null = null
    if (body?.propiedadId) {
      const prop = await db.propiedad.findUnique({ where: { id: String(body.propiedadId) }, select: { id: true } })
      if (prop) propiedadId = prop.id
    }

    // FK: centro de costo (opcional)
    let centroCostoId: string | null = null
    if (body?.centroCostoId) {
      const cc = await db.centroCostoMaster.findUnique({ where: { id: String(body.centroCostoId) }, select: { id: true } })
      if (cc) centroCostoId = cc.id
    }

    // FK: asignado (por defecto el personal vinculado al perfil móvil)
    let asignadoId: string | null = null
    const asignadoCandidato = body?.asignadoId || profile.personalId || null
    if (asignadoCandidato) {
      const per = await db.personal.findUnique({ where: { id: String(asignadoCandidato) }, select: { id: true } })
      if (per) asignadoId = per.id
    }

    // Fotos antes/después (data URLs) con tope de seguridad
    const sanitizeFotos = (v: any): string[] => {
      if (!Array.isArray(v)) return []
      return v.filter((x) => typeof x === 'string' && x.length > 0).slice(0, 12)
    }
    const fotosAntes = sanitizeFotos(body?.fotosAntes)
    const fotosDespues = sanitizeFotos(body?.fotosDespues)

    // Tareas (lista de textos)
    const tareasInput: { descripcion: string }[] = Array.isArray(body?.tareas)
      ? body.tareas
          .map((t: any) => (typeof t === 'string' ? t : t?.descripcion))
          .map((d: any) => String(d || '').trim())
          .filter((d: string) => d.length > 0)
          .slice(0, 30)
          .map((d: string) => ({ descripcion: d.slice(0, 300) }))
      : []

    // Correlativo seguro con reintentos
    let otNum: string | null = null
    for (let i = 0; i < 3; i++) {
      try {
        const next = await generarCorrelativoDB(db, 'OrdenTrabajo', 'OT', 4)
        const exists = await db.ordenTrabajo.findFirst({ where: { otNum: next }, select: { id: true } })
        if (!exists) { otNum = next; break }
      } catch (e: any) {
        console.warn('[movil/ots] error correlativo intento', i + 1, e?.message)
      }
    }
    if (!otNum) return NextResponse.json({ error: 'No se pudo generar el número de OT. Intente nuevamente.' }, { status: 500 })

    const creada = await db.ordenTrabajo.create({
      data: {
        otNum,
        titulo: titulo.slice(0, 200),
        tipo,
        prioridad,
        estado: 'Pendiente',
        ubicacion,
        descripcion,
        notas,
        progreso: 0,
        creadoPor: profile.userId || null,
        creadoPorNombre: profile.name || 'Móvil',
        perfilMovilId: profile.id,
        propiedadId,
        centroCostoId,
        asignadoId,
        fotosAntes: fotosAntes.length > 0 ? JSON.stringify(fotosAntes) : null,
        fotosDespues: fotosDespues.length > 0 ? JSON.stringify(fotosDespues) : null,
        tareas: tareasInput.length > 0 ? { create: tareasInput.map(d => ({ descripcion: d.descripcion, cantidad: 1, estado: 'Pendiente' })) } : undefined,
      },
      select: {
        id: true, otNum: true, titulo: true, tipo: true, prioridad: true, estado: true,
        ubicacion: true, descripcion: true, notas: true, progreso: true,
        fotosAntes: true, fotosDespues: true, createdAt: true, updatedAt: true,
        asignado: { select: { id: true, nombre: true } },
        propiedad: { select: { id: true, nombre: true } },
      },
    })

    clearListCache()

    return NextResponse.json({
      ok: true,
      ot: {
        ...creada,
        fotosAntes: [],
        fotosDespues: [],
        fotosAntesCount: parseFotosCount(creada.fotosAntes),
        fotosDespuesCount: parseFotosCount(creada.fotosDespues),
      },
    }, { status: 201 })
  } catch (error: any) {
    console.error('[movil/ots] POST error:', error)
    const msg = String(error?.message || '')
    if (msg.includes('Unique') && msg.includes('otNum')) {
      return NextResponse.json({ error: 'Número de OT duplicado, intente nuevamente.' }, { status: 409 })
    }
    if (msg.includes('foreign key')) {
      return NextResponse.json({ error: 'Referencia inválida (propiedad o asignado no existe).' }, { status: 400 })
    }
    return NextResponse.json({ error: 'Error al crear OT' }, { status: 500 })
  }
}
