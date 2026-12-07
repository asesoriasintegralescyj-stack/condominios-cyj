import { NextRequest, NextResponse } from 'next/server'
import { db, pgQuery } from '@/lib/db'
import { getCurrentSession } from '@/lib/auth'
import { apiError, handlePrismaError } from '@/lib/api-helpers'
import {
  sendSolicitudCompraEmail,
  type MaterialSolicitud,
} from '@/lib/email-solicitud-compra'
import { backupSolicitudToDrive } from '@/lib/backup-helpers'
import { runOnce } from '@/lib/schema-guard'
import { clearProyectosListCache } from '@/lib/proyectos-cache'
import { getListCache, setListCache, clearListCache } from '@/lib/list-cache'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const CONDOMINIO_LAGUNA_NORTE = 'cmo9f3x7j0000ktyeb0rzhwt9'

/**
 * Auto-migra la tabla SolicitudCompra agregando columnas faltantes.
 * Esto es necesario cuando el Prisma schema se actualiza pero la BD no.
 * Se ejecuta una sola vez (las columnas se verifican antes de agregar).
 */
// P18: auto-migración con pg nativo (1 round-trip de catálogo en frío)
async function ensureColumns() {
  const cols: { name: string; type: string; default?: string }[] = [
    { name: 'moneda', type: 'TEXT', default: "'CLP'" },
    { name: 'proyectoId', type: 'TEXT' },
    { name: 'proyectoNombre', type: 'TEXT' },
    { name: 'otId', type: 'TEXT' },
    { name: 'otCodigo', type: 'TEXT' },
    { name: 'centroCostoId', type: 'TEXT' },
    { name: 'submittedAt', type: 'TIMESTAMPTZ' },
  ]
  try {
    const rows = await pgQuery<{ column_name: string | null; index_name: string | null }>(
      `SELECT column_name::text AS column_name, null::text AS index_name
         FROM information_schema.columns WHERE table_name='SolicitudCompra'
      UNION ALL
      SELECT null::text, indexname::text FROM pg_indexes
         WHERE indexname IN ('SolicitudCompra_proyectoId_idx','SolicitudCompra_otId_idx','SolicitudCompra_centroCostoId_idx')`
    )
    const colSet = new Set(rows.map(r => r.column_name).filter(Boolean) as string[])
    const idxSet = new Set(rows.map(r => r.index_name).filter(Boolean) as string[])

    for (const col of cols) {
      if (!colSet.has(col.name)) {
        const def = col.default ? ` DEFAULT ${col.default}` : ''
        try {
          await pgQuery(`ALTER TABLE "SolicitudCompra" ADD COLUMN "${col.name}" ${col.type}${def}`)
          console.log(`[ensureColumns] Columna ${col.name} agregada`)
        } catch (e: any) {
          if (!/already exists/i.test(String(e?.message))) {
            console.warn(`[ensureColumns] Error con ${col.name}:`, e?.message)
          }
        }
      }
    }

    const idxs = [
      { name: 'SolicitudCompra_proyectoId_idx', on: '"SolicitudCompra"("proyectoId")' },
      { name: 'SolicitudCompra_otId_idx', on: '"SolicitudCompra"("otId")' },
      { name: 'SolicitudCompra_centroCostoId_idx', on: '"SolicitudCompra"("centroCostoId")' },
    ]
    for (const idx of idxs) {
      if (!idxSet.has(idx.name)) {
        try {
          await pgQuery(`CREATE INDEX "${idx.name}" ON ${idx.on}`)
          console.log(`[ensureColumns] Índice ${idx.name} creado`)
        } catch { /* ignore */ }
      }
    }
  } catch (e) {
    console.warn('[ensureColumns SC] Falló catalogación pg, sin cambios:', (e as any)?.message)
  }
}

// GET - Listar solicitudes de compra con filtros
// Para roles no-admin: solo ven las que ellos crearon (solicitadoPorId = session.userId)
// Excepción: supervisor y auditor ven todas (necesitan para aprobar/auditar)
export async function GET(request: NextRequest) {
  const session = await getCurrentSession()
  if (!session) return apiError('No autenticado', 401)

  try {
    // Auto-migrar columnas faltantes (idempotente)
    await runOnce('schema:solicitudCompra', ensureColumns)

    const searchParams = request.nextUrl.searchParams
    const search = searchParams.get('search') || ''
    const estado = searchParams.get('estado') || ''
    const prioridad = searchParams.get('prioridad') || ''
    const origenTipo = searchParams.get('origenTipo') || ''
    const proyectoId = searchParams.get('proyectoId') || ''
    const otId = searchParams.get('otId') || ''
    const centroCostoId = searchParams.get('centroCostoId') || ''
    const fechaDesde = searchParams.get('fechaDesde') || ''
    const fechaHasta = searchParams.get('fechaHasta') || ''
    const filterCodigo = searchParams.get('codigo') || ''

    // Paginación opcional (?limit=&offset=). Sin parámetros: lista completa (compatibilidad).
    const limitRaw = Number(searchParams.get('limit'))
    const offsetRaw = Number(searchParams.get('offset'))
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.floor(limitRaw), 500) : null
    const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.floor(offsetRaw) : null

    const where: any = {
      condominioId: CONDOMINIO_LAGUNA_NORTE,
    }

    // Filtro por rol:
    // - admin, supervisor, auditor: ven todas
    // - usuario, personal: solo las que crearon ellos
    const soloPropias = session.user.rol !== 'admin' && session.user.rol !== 'supervisor' && session.user.rol !== 'auditor'
    // (para el fallback Prisma de más abajo)
    if (soloPropias) where.solicitadoPorId = session.userId

    if (estado) where.estado = estado
    if (prioridad) where.prioridad = prioridad
    if (origenTipo) where.origenTipo = origenTipo
    if (proyectoId) where.proyectoId = proyectoId
    if (otId) where.otId = otId
    if (centroCostoId) where.centroCostoId = centroCostoId
    if (filterCodigo) where.codigo = filterCodigo

    // Filtro por rango de fechas
    if (fechaDesde || fechaHasta) {
      where.fechaSolicitud = {}
      if (fechaDesde) where.fechaSolicitud.gte = new Date(fechaDesde)
      if (fechaHasta) where.fechaSolicitud.lte = new Date(fechaHasta + 'T23:59:59.999Z')
    }

    if (search) {
      where.OR = [
        { codigo: { contains: search, mode: 'insensitive' } },
        { titulo: { contains: search, mode: 'insensitive' } },
        { descripcion: { contains: search, mode: 'insensitive' } },
        { solicitadoPor: { contains: search, mode: 'insensitive' } },
        { proyectoNombre: { contains: search, mode: 'insensitive' } },
        { otCodigo: { contains: search, mode: 'insensitive' } },
      ]
    }

    // Caché corta del listado (10 s). Las escrituras la invalidan.
    const cacheKey = `sc|${search}|${estado}|${prioridad}|${origenTipo}|${proyectoId}|${otId}|${centroCostoId}|${fechaDesde}|${fechaHasta}|${filterCodigo}|${limit ?? ''}|${offset ?? ''}|${soloPropias ? session.userId : 'all'}`
    const cached = getListCache<any[]>(cacheKey)
    if (cached) {
      return NextResponse.json(cached, { headers: { 'X-Cache': 'HIT' } })
    }

    // P18: pg nativo (misma data: 2.1s → ~300ms; Prisma+pgbouncer multiplicaba latencia)
    let solicitudes: any[]
    try {
      const parts: string[] = ['"condominioId" = $1']
      const params: unknown[] = [CONDOMINIO_LAGUNA_NORTE]
      if (soloPropias) { params.push(session.userId); parts.push(`"solicitadoPorId" = $${params.length}`) }
      if (estado) { params.push(estado); parts.push(`"estado" = $${params.length}`) }
      if (prioridad) { params.push(prioridad); parts.push(`"prioridad" = $${params.length}`) }
      if (origenTipo) { params.push(origenTipo); parts.push(`"origenTipo" = $${params.length}`) }
      if (proyectoId) { params.push(proyectoId); parts.push(`"proyectoId" = $${params.length}`) }
      if (otId) { params.push(otId); parts.push(`"otId" = $${params.length}`) }
      if (centroCostoId) { params.push(centroCostoId); parts.push(`"centroCostoId" = $${params.length}`) }
      if (fechaDesde) { params.push(new Date(fechaDesde)); parts.push(`"fechaSolicitud" >= $${params.length}`) }
      if (fechaHasta) { params.push(new Date(fechaHasta + 'T23:59:59.999Z')); parts.push(`"fechaSolicitud" <= $${params.length}`) }
      if (filterCodigo) { params.push(filterCodigo); parts.push(`"codigo" = $${params.length}`) }
      if (search) {
        params.push(`%${search}%`)
        const p = params.length
        parts.push(`("codigo" ILIKE $${p} OR "titulo" ILIKE $${p} OR "descripcion" ILIKE $${p} OR "solicitadoPor" ILIKE $${p} OR "proyectoNombre" ILIKE $${p} OR "otCodigo" ILIKE $${p})`)
      }
      const pagination: string[] = []
      if (limit !== null) { params.push(limit); pagination.push(`LIMIT $${params.length}`) }
      if (offset !== null) { params.push(offset); pagination.push(`OFFSET $${params.length}`) }
      solicitudes = await pgQuery<any[]>(
        `SELECT * FROM "SolicitudCompra" WHERE ${parts.join(' AND ')} ORDER BY "createdAt" DESC ${pagination.join(' ')}`,
        params
      )
    } catch (pgErr: any) {
      console.warn('[SC GET] pg nativo falló, usando Prisma:', pgErr.message?.slice(0, 100))
      solicitudes = await db.solicitudCompra.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...(limit !== null ? { take: limit } : {}),
        ...(offset !== null ? { skip: offset } : {}),
      })
    }

    // Parse materiales JSON for client convenience
    const parsed = solicitudes.map((s) => ({
      ...s,
      materiales: s.materiales ? safeParseMateriales(s.materiales) : [],
      links: safeParseLinks(s.links),
    }))

    setListCache(cacheKey, parsed)
    return NextResponse.json(parsed, { headers: { 'X-Cache': 'MISS' } })
  } catch (error) {
    console.error('Error fetching solicitudes de compra:', error)
    return handlePrismaError(error)
  }
}

// POST - Crear solicitud de compra y enviar email
export async function POST(request: NextRequest) {
  const session = await getCurrentSession()
  if (!session) return apiError('No autenticado', 401)

  try {
    // Auto-migrar columnas faltantes (idempotente)
    await runOnce('schema:solicitudCompra', ensureColumns)

    const body = await request.json()

    // Generar codigo SC-XXXX usando tabla de secuencias
    const { generarCorrelativoDB } = await import('@/lib/utils')
    const codigo = await generarCorrelativoDB(db, 'SolicitudCompra', 'SC', 4)

    // Normalize materiales
    const materialesRaw: MaterialSolicitud[] = Array.isArray(body.materiales)
      ? body.materiales.map((m: any) => ({
          nombre: String(m.nombre ?? m.descripcion ?? '').trim(),
          cantidad: Number(m.cantidad) || 0,
          unidad: String(m.unidad ?? 'unidad').trim(),
          precioEstimado: Number(m.precioEstimado ?? m.precioUnit ?? 0) || 0,
          total: Number(m.total ?? (Number(m.cantidad) || 0) * (Number(m.precioEstimado ?? m.precioUnit ?? 0) || 0)) || 0,
        }))
      : []

    const totalEstimado =
      body.totalEstimado != null
        ? Number(body.totalEstimado)
        : materialesRaw.reduce((acc, m) => acc + (m.total || 0), 0)

    const solicitadoPor =
      body.solicitadoPor ??
      (session.user
        ? `${session.user.nombre}${session.user.apellido ? ' ' + session.user.apellido : ''}`.trim()
        : null)

    // Si viene de OT/Proyecto con origenTipo, se crea directo en "Solicitado" (comportamiento original).
    // Si es creación manual sin origen, se crea en "Borrador".
    const isFromOrigen = body.origenTipo && body.origenId
    const initialEstado = isFromOrigen ? 'Solicitado' : (body.estado || 'Borrador')

    const data = {
      codigo,
      titulo: String(body.titulo || '').trim(),
      descripcion: body.descripcion ? String(body.descripcion) : null,
      estado: initialEstado,
      prioridad: body.prioridad || 'Media',
      moneda: body.moneda || 'CLP',
      origenTipo: body.origenTipo || null,
      origenId: body.origenId || null,
      origenCodigo: body.origenCodigo || null,
      // Asociación a Proyecto/OT
      proyectoId: body.proyectoId || null,
      proyectoNombre: body.proyectoNombre || null,
      otId: body.otId || null,
      otCodigo: body.otCodigo || null,
      // Centro de costos
      centroCostoId: body.centroCostoId || null,
      // Materiales
      materiales: materialesRaw.length > 0 ? JSON.stringify(materialesRaw) : null,
      totalEstimado,
      solicitadoPor,
      solicitadoPorId: body.solicitadoPorId || session.user.id,
      fechaEspera: body.fechaEspera ? String(body.fechaEspera) : null,
      proveedorSugerido: body.proveedorSugerido ? String(body.proveedorSugerido) : null,
      observaciones: body.observaciones ? String(body.observaciones) : null,
      links: Array.isArray(body.links) && body.links.length > 0
        ? JSON.stringify(body.links.map((l: any) => String(l || '').trim()).filter((l: string) => l !== ''))
        : null,
      emailEnviado: false,
      condominioId: CONDOMINIO_LAGUNA_NORTE,
      // Si viene de origen, ya se envió a revisión
      submittedAt: isFromOrigen ? new Date() : null,
      // Si viene de origen, arrancar en etapa de aprobación
      etapaAprobacion: isFromOrigen ? 'Pendiente Supervisor' : 'Sin etapa',
    }

    if (!data.titulo) {
      return apiError('El título es obligatorio', 400)
    }

    // Si no es de origen y el estado es Solicitado (envío a revisión), validar valorización
    if (!isFromOrigen && initialEstado === 'Solicitado') {
      const cleanItems = materialesRaw.filter((m) => m.nombre && m.nombre.trim() !== '')
      if (cleanItems.length === 0) {
        return apiError('Debe agregar al menos un material con nombre para enviar a revisión', 400)
      }
      for (const item of cleanItems) {
        if (!item.cantidad || item.cantidad <= 0) {
          return apiError(`Cantidad inválida en ítem "${item.nombre}". Debe ser mayor a 0.`, 400)
        }
        if (!item.precioEstimado || item.precioEstimado <= 0) {
          return apiError(`Precio unitario inválido en ítem "${item.nombre}". Debe ser mayor a 0.`, 400)
        }
      }
      if (!totalEstimado || totalEstimado <= 0) {
        return apiError('La valorización total debe ser mayor a 0', 400)
      }
    }

    const solicitud = await db.solicitudCompra.create({ data })
    clearListCache()

    // If the solicitud originated from a Proyecto, fetch the project's
    // fotosAntes / fotosDespues and cotizaciones links so they can be
    // embedded into the PDF attachment that goes with the email.
    let fotosAntes: string[] = []
    let fotosDespues: string[] = []
    let cotizacionesLinks: string[] = []
    let materialesLinks: string[] = []
    if (solicitud.origenTipo === 'Proyecto' && solicitud.origenId) {
      try {
        const proyectoOrigen = await db.proyecto.findUnique({
          where: { id: solicitud.origenId },
          select: {
            fotosAntes: true,
            fotosDespues: true,
            cotizaciones: true,
            materiales: { select: { linkCompra: true } },
          },
        })
        if (proyectoOrigen) {
          // Limit to a maximum of 3 photos per type to keep the PDF / email
          // attachment from growing too large.
          fotosAntes = parseStringArray(proyectoOrigen.fotosAntes).slice(0, 3)
          fotosDespues = parseStringArray(proyectoOrigen.fotosDespues).slice(0, 3)
          cotizacionesLinks = extractCotizacionLinks(proyectoOrigen.cotizaciones)
          materialesLinks = proyectoOrigen.materiales
            .map((m) => (m.linkCompra || '').trim())
            .filter((l) => l !== '')
        }
      } catch (e) {
        console.warn(
          `[SolicitudCompra ${codigo}] No se pudo obtener fotos/cotizaciones del proyecto origen:`,
          e
        )
      }

      // ─── Actualizar proyecto con la SC vinculada ───
      try {
        // Usar raw SQL para leer scsVinculadas (Prisma select puede fallar si columna no existe)
        clearProyectosListCache()
        const [proyectoRow] = await db.$queryRawUnsafe<{ scsVinculadas: string | null }[]>(
          `SELECT "scsVinculadas" FROM "Proyecto" WHERE "id" = $1`,
          solicitud.origenId
        )
        if (proyectoRow) {
          const existing: any[] = proyectoRow.scsVinculadas ? JSON.parse(proyectoRow.scsVinculadas) : []
          if (!existing.find((s: any) => s.id === solicitud.id)) {
            existing.push({
              id: solicitud.id,
              codigo: solicitud.codigo,
              titulo: solicitud.titulo,
              estado: solicitud.estado,
              createdAt: new Date().toISOString(),
            })
            await db.$executeRawUnsafe(
              `UPDATE "Proyecto" SET "scsVinculadas" = $1 WHERE "id" = $2`,
              JSON.stringify(existing), solicitud.origenId
            )
            console.log(`[SC POST] Proyecto actualizado con SC ${solicitud.codigo}`)
          }
        }
      } catch (proyErr: any) {
        console.warn(`[SC POST] No se pudo actualizar proyecto con SC vinculada: ${proyErr?.message || proyErr}`)
      }
    }

    // Also include any linkCompra provided in the materiales payload itself
    const linksFromMateriales = materialesRaw
      .map((m: any) => (m.linkCompra || '').trim())
      .filter((l: string) => l !== '')
    if (linksFromMateriales.length > 0) {
      materialesLinks = Array.from(new Set([...materialesLinks, ...linksFromMateriales]))
    }

    // Parsear links persistidos en la SC
    const scLinks = parseStringArray(solicitud.links)

    // Intentar enviar email (no falla si SMTP no está configurado)
    const emailResult = await sendSolicitudCompraEmail({
      codigo: solicitud.codigo,
      titulo: solicitud.titulo,
      descripcion: solicitud.descripcion,
      prioridad: solicitud.prioridad,
      estado: solicitud.estado,
      materiales: materialesRaw,
      totalEstimado: solicitud.totalEstimado,
      solicitadoPor: solicitud.solicitadoPor,
      fechaSolicitud: solicitud.fechaSolicitud
        ? solicitud.fechaSolicitud.toISOString()
        : null,
      fechaEspera: solicitud.fechaEspera,
      proveedorSugerido: solicitud.proveedorSugerido,
      observaciones: solicitud.observaciones,
      origenCodigo: solicitud.origenCodigo,
      origenTipo: solicitud.origenTipo,
      fotosAntes,
      fotosDespues,
      cotizacionesLinks,
      links: scLinks,
      materialesLinks,
    })

    let updated = solicitud
    if (emailResult.ok) {
      updated = await db.solicitudCompra.update({
        where: { id: solicitud.id },
        data: {
          emailEnviado: true,
          emailEnviadoA: 'administracionlagunanorte@gmail.com',
          emailFechaEnvio: new Date(),
        },
      })
      clearListCache()
    } else if (emailResult.skipped) {
      console.warn(
        `[SolicitudCompra ${codigo}] Email omitido: ${emailResult.error || 'SMTP no configurado'}`
      )
    } else {
      console.error(
        `[SolicitudCompra ${codigo}] Error enviando email: ${emailResult.error}`
      )
    }

    // Respaldo automático a Google Drive (fire-and-forget)
    void backupSolicitudToDrive(updated.id)

    return NextResponse.json(
      {
        ...updated,
        materiales: materialesRaw,
        links: scLinks,
        emailEnviado: updated.emailEnviado,
        emailSkipped: emailResult.skipped === true,
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('Error creating solicitud de compra:', error)
    return handlePrismaError(error)
  }
}


function safeParseMateriales(raw: string): MaterialSolicitud[] {
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed
    return []
  } catch {
    return []
  }
}

function safeParseLinks(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string')
    }
    return []
  } catch {
    return []
  }
}

/**
 * Parses a JSON-encoded string array (used for fotosAntes / fotosDespues
 * in Proyecto) and returns a clean string[].
 */
function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string')
    }
    return []
  } catch {
    return []
  }
}

/**
 * The cotizaciones field of a Proyecto can be either:
 *  - A JSON array of { nombre, archivo, tipo } objects (base64 data URLs),
 *    in which case we don't extract any "links" (the archive would be too
 *    large to embed in the email PDF).
 *  - A JSON array of plain URL strings.
 *  - A free-text string containing URLs.
 *
 * We try to extract any http(s) URLs found and return them so they can be
 * listed in the PDF attachment as references.
 */
function extractCotizacionLinks(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      const links: string[] = []
      for (const item of parsed) {
        if (typeof item === 'string' && /^https?:\/\//i.test(item)) {
          links.push(item)
        } else if (item && typeof item === 'object' && typeof item.archivo === 'string') {
          if (/^https?:\/\//i.test(item.archivo)) {
            links.push(item.archivo)
          } else if (typeof item.nombre === 'string') {
            // Not a link (likely a base64 data URL) — record its name only
            links.push(item.nombre)
          }
        }
      }
      return links
    }
    if (typeof parsed === 'string') {
      const matches = parsed.match(/https?:\/\/[^\s"',)]+/gi)
      return matches || []
    }
  } catch {
    // not JSON, treat as plain text
  }
  if (typeof raw === 'string') {
    const matches = raw.match(/https?:\/\/[^\s"',)]+/gi)
    return matches || []
  }
  return []
}
