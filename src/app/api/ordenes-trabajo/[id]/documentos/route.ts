import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentSession, hasPermission } from '@/lib/auth'
import { apiError } from '@/lib/api-helpers'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

// Limites: cada request lleva ~1M chars (≈0,75 MB reales) y el documento completo
// se limita a ~33 MB reales (45M chars en base64) para proteger la BD y el servidor.
const MAX_CHUNK_CHARS = 2_000_000
const MAX_DOC_CHARS = 45_000_000
const MAX_DOC_BYTES = 30 * 1024 * 1024
const MAX_NOMBRE = 255
const MAX_TIPO = 120

// GET - Lista documentos de la OT SIN el contenido (solo metadatos)
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getCurrentSession()
  if (!session) return apiError('No autenticado', 401)
  if (session.user.rol !== 'admin' && !hasPermission(session.user.rol, 'ots.ver', session.userPermisos)) {
    return apiError('Sin permisos', 403)
  }
  try {
    const { id } = await params
    const rows = await db.$queryRawUnsafe<any[]>(
      `SELECT id, nombre, tipo,
        CASE
          WHEN strpos(archivo, ',') > 0
            THEN GREATEST(0, floor((octet_length(archivo) - strpos(archivo, ',')) * 3.0 / 4.0))::bigint
          ELSE octet_length(archivo)::bigint
        END AS bytes
       FROM "OTDocumento"
       WHERE "otId" = $1
       ORDER BY id`,
      id
    )
    return NextResponse.json(
      rows.map((r) => ({
        id: r.id,
        nombre: r.nombre,
        tipo: r.tipo,
        tamaño: Number(r.bytes) || 0,
      }))
    )
  } catch (error: any) {
    console.error('[OT Documentos GET] Error:', error)
    return NextResponse.json({ error: 'No se pudieron cargar los documentos.' }, { status: 500 })
  }
}

// POST - Subida por partes:
//   { action: 'init', nombre, tipo, tamaño }        → crea registro vacío y devuelve { id }
//   { action: 'chunk', docId, chunk }              → agrega un trozo (string base64/data URL)
//   { action: 'finalize', docId, esperado }        → valida largo total
//   { action: 'cancel', docId }                    → elimina registro parcial
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getCurrentSession()
  if (!session) return apiError('No autenticado', 401)
  if (session.user.rol !== 'admin' && !hasPermission(session.user.rol, 'ots.editar', session.userPermisos)) {
    return apiError('Sin permisos', 403)
  }
  try {
    const { id: otId } = await params

    // Verificar que la OT existe (cualquier error de JSON se informa claro)
    let body: any
    try {
      body = await request.json()
    } catch {
      return apiError('Solicitud inválida.', 400)
    }
    const action = String(body?.action || '')

    if (action === 'init') {
      const ot = await db.ordenTrabajo.findUnique({ where: { id: otId }, select: { id: true } })
      if (!ot) return apiError('OT no encontrada', 404)
      const nombre = String(body?.nombre || '').trim().slice(0, MAX_NOMBRE)
      if (!nombre) return apiError('El documento debe tener un nombre.', 400)
      const tipo = String(body?.tipo || 'application/octet-stream').trim().slice(0, MAX_TIPO) || 'application/octet-stream'
      const tamaño = Number(body?.tamaño) || 0
      if (tamaño > MAX_DOC_BYTES) {
        return apiError('El documento supera el máximo de 30 MB.', 400)
      }
      const creado = await db.oTDocumento.create({
        data: { nombre, tipo, archivo: '', otId },
        select: { id: true },
      })
      return NextResponse.json({ ok: true, id: creado.id })
    }

    if (action === 'chunk') {
      const docId = String(body?.docId || '')
      const chunk = body?.chunk
      if (!docId) return apiError('Falta el documento.', 400)
      if (typeof chunk !== 'string' || chunk.length === 0) return apiError('Trozo vacío.', 400)
      if (chunk.length > MAX_CHUNK_CHARS) return apiError('Trozo demasiado grande.', 400)

      const rows = await db.$queryRawUnsafe<any[]>(
        `SELECT COALESCE(octet_length(archivo), 0)::bigint AS len FROM "OTDocumento" WHERE id = $1 AND "otId" = $2`,
        docId,
        otId
      )
      if (rows.length === 0) return apiError('Documento no encontrado', 404)
      const actual = Number(rows[0].len) || 0
      if (actual + chunk.length > MAX_DOC_CHARS) {
        await db.$executeRawUnsafe(`DELETE FROM "OTDocumento" WHERE id = $1 AND "otId" = $2`, docId, otId).catch(() => {})
        return apiError('El documento supera el tamaño máximo permitido (30 MB).', 400)
      }
      await db.$executeRawUnsafe(
        `UPDATE "OTDocumento" SET archivo = archivo || $1 WHERE id = $2 AND "otId" = $3`,
        chunk,
        docId,
        otId
      )
      return NextResponse.json({ ok: true, recibido: actual + chunk.length })
    }

    if (action === 'finalize') {
      const docId = String(body?.docId || '')
      const esperado = Number(body?.esperado) || 0
      if (!docId) return apiError('Falta el documento.', 400)
      const rows = await db.$queryRawUnsafe<any[]>(
        `SELECT nombre, COALESCE(octet_length(archivo), 0)::bigint AS len, left(archivo, 40) AS inicio
         FROM "OTDocumento" WHERE id = $1 AND "otId" = $2`,
        docId,
        otId
      )
      if (rows.length === 0) return apiError('Documento no encontrado', 404)
      const len = Number(rows[0].len) || 0
      const inicio = String(rows[0].inicio || '')
      const valido = len > 0 && (esperado <= 0 || esPesoValido(len, esperado)) && /^data:[^;]+;base64,/.test(inicio)
      if (!valido) {
        await db.$executeRawUnsafe(`DELETE FROM "OTDocumento" WHERE id = $1 AND "otId" = $2`, docId, otId).catch(() => {})
        return apiError('La subida del documento quedó incompleta. Intenta nuevamente.', 400)
      }
      return NextResponse.json({ ok: true, id: docId, nombre: rows[0].nombre, bytes: len })
    }

    if (action === 'cancel') {
      const docId = String(body?.docId || '')
      if (docId) {
        await db.$executeRawUnsafe(`DELETE FROM "OTDocumento" WHERE id = $1 AND "otId" = $2`, docId, otId).catch(() => {})
      }
      return NextResponse.json({ ok: true })
    }

    return apiError('Acción inválida.', 400)
  } catch (error: any) {
    console.error('[OT Documentos POST] Error:', error)
    return NextResponse.json({ error: 'No se pudo guardar el documento.' }, { status: 500 })
  }
}

// (mantener compatibilidad de nombre de parámetro otId en una función pura)
function esPesoValido(real: number, esperado: number) {
  return Math.abs(real - esperado) <= 4
}
