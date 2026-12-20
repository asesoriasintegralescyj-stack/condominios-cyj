import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getMovilProfileFromRequest } from '@/lib/movil-auth'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

// Catálogos mínimos para crear OT desde el móvil (solo OT)
export async function GET(request: NextRequest) {
  const profile = await getMovilProfileFromRequest(request)
  if (!profile) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })

  try {
    const [propiedades, centrosCosto] = await Promise.all([
      db.propiedad.findMany({
        orderBy: { nombre: 'asc' },
        take: 500,
        select: { id: true, nombre: true, tipo: true, estado: true },
      }),
      db.centroCostoMaster.findMany({
        where: { estado: 'Activo' },
        orderBy: { codigo: 'asc' },
        take: 200,
        select: { id: true, codigo: true, nombre: true },
      }),
    ])

    return NextResponse.json({
      propiedades,
      centrosCosto,
      perfil: {
        id: profile.id,
        name: profile.name,
        personalId: profile.personalId,
        permissions: profile.permissions,
      },
    })
  } catch (error: any) {
    console.error('[movil/catalogos] GET error:', error)
    return NextResponse.json({ error: 'Error al cargar catálogos' }, { status: 500 })
  }
}
