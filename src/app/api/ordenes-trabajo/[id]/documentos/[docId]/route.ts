import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentSession, hasPermission } from '@/lib/auth'
import { apiError } from '@/lib/api-helpers'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

async function obtenerDoc(otId: string, docId: string) {
  const rows = await db.$queryRawUnsafe<any[]>(
    `SELECT id, nombre, tipo, archivo FROM "OTDocumento" WHERE id = $1 AND "otId" = $2`,
    docId,
    otId
  )
  return rows[0] || null
}

// GET - Descarga el documento (binario) con su nombre original
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; docId: string }> }
) {
  const session = await getCurrentSession()
  if (!session) return apiError('No autenticado', 401)
  if (session.user.rol !== 'admin' && !hasPermission(session.user.rol, 'ots.ver', session.userPermisos)) {
    return apiError('Sin permisos', 403)
  }
  try {
    const { id, docId } = await params
    const doc = await obtenerDoc(id, docId)
    if (!doc) return apiError('Documento no encontrado', 404)
    const archivo: string = doc.archivo || ''
    if (!archivo) return apiError('El documento está incompleto.', 409)

    let buffer: Buffer
    let mime: string = doc.tipo || 'application/octet-stream'
    const m = archivo.match(/^data:([^;]+);base64,([\s\S]*)$/)
    if (m) {
      mime = m[1] || mime
      buffer = Buffer.from(m[2], 'base64')
    } else if (/^https?:\/\//i.test(archivo)) {
      return NextResponse.redirect(archivo)
    } else {
      buffer = Buffer.from(archivo, 'base64')
    }

    const nombre: string = doc.nombre || 'documento'
    const ascii = nombre.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_')
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Content-Length': String(buffer.length),
        'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (error: any) {
    console.error('[OT Documento GET] Error:', error)
    return NextResponse.json({ error: 'No se pudo descargar el documento.' }, { status: 500 })
  }
}

// DELETE - Elimina un documento de la OT
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; docId: string }> }
) {
  const session = await getCurrentSession()
  if (!session) return apiError('No autenticado', 401)
  if (session.user.rol !== 'admin' && !hasPermission(session.user.rol, 'ots.editar', session.userPermisos)) {
    return apiError('Sin permisos', 403)
  }
  try {
    const { id, docId } = await params
    await db.$executeRawUnsafe(`DELETE FROM "OTDocumento" WHERE id = $1 AND "otId" = $2`, docId, id)
    return NextResponse.json({ ok: true })
  } catch (error: any) {
    console.error('[OT Documento DELETE] Error:', error)
    return NextResponse.json({ error: 'No se pudo eliminar el documento.' }, { status: 500 })
  }
}
