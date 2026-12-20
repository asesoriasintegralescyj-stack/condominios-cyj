import { NextRequest, NextResponse } from 'next/server'
import { db, withRetry } from '@/lib/db'
import { getMovilProfileFromRequest } from '@/lib/movil-auth'
import { parseRondaQr, rondaQrCod } from '@/lib/ronda-qr'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

function parseCoord(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v)
    if (Number.isFinite(n)) return n
  }
  return null
}

/**
 * POST /api/movil/qr/scan
 * Registra la lectura de un QR por parte del perfil móvil autenticado.
 * Guarda quién lo registró (profileId, scannedBy=nombre y código en notas)
 * en la misma tabla MovilQrScan que usa el sistema web / rondas.
 *
 * Body: { code: string, latitude?, longitude?, notes? }
 */
export async function POST(request: NextRequest) {
  const profile = await getMovilProfileFromRequest(request)
  if (!profile) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })

  try {
    const body = await request.json().catch(() => ({}))
    const raw = String(body?.code ?? body?.raw ?? body?.qr ?? '').trim()
    if (!raw) return NextResponse.json({ error: 'Código QR requerido' }, { status: 400 })
    if (raw.length > 400) return NextResponse.json({ error: 'Código QR inválido' }, { status: 400 })

    // Buscar la ubicación por el contenido exacto del QR (sin distinguir mayúsculas)
    let loc = await withRetry(() =>
      db.movilQrLocation.findFirst({
        where: { code: { equals: raw, mode: 'insensitive' } },
      }),
    )

    // Si es un QR de ronda LNRONDA válido y todavía no existe en la BD, crearlo
    const parsed = parseRondaQr(raw)
    if (!loc && parsed) {
      if (!parsed.valid) {
        return NextResponse.json(
          { error: 'QR de ronda inválido (código de verificación incorrecto)' },
          { status: 400 },
        )
      }
      const code = `LNRONDA|${parsed.pointId}|${rondaQrCod(parsed.pointId)}`
      const numero = String(parsed.pointNumber).padStart(2, '0')
      loc = await withRetry(() =>
        db.movilQrLocation.upsert({
          where: { code },
          update: {},
          create: {
            code,
            name: `Punto de ronda N° ${numero}`,
            location: 'Ronda',
            description: `Punto de ronda N° ${numero}`,
            active: true,
            createdBy: 'ronda-laguna-norte',
          },
        }),
      )
    }

    if (!loc) {
      return NextResponse.json(
        { error: `Código QR no reconocido: ${raw.slice(0, 80)}` },
        { status: 404 },
      )
    }
    if (!loc.active) {
      return NextResponse.json(
        { error: `La ubicación ${loc.name} está inactiva` },
        { status: 400 },
      )
    }

    const latitude = parseCoord(body?.latitude)
    const longitude = parseCoord(body?.longitude)
    const userNote = typeof body?.notes === 'string' ? body.notes.trim().slice(0, 400) : ''
    const codeTag = profile.accessCode ? `[Código: ${profile.accessCode}]` : ''
    const notes = [userNote, codeTag].filter(Boolean).join(' ')

    const scan = await withRetry(() =>
      db.movilQrScan.create({
        data: {
          qrLocationId: loc.id,
          scannedBy: profile.name,
          profileId: profile.id,
          latitude,
          longitude,
          notes,
        },
      }),
    )

    return NextResponse.json(
      {
        ok: true,
        scan: {
          id: scan.id,
          createdAt: scan.createdAt,
          latitude: scan.latitude,
          longitude: scan.longitude,
          notes: scan.notes,
          scannedBy: scan.scannedBy,
          profileId: scan.profileId,
          location: {
            id: loc.id,
            name: loc.name,
            location: loc.location,
            code: loc.code,
          },
          perfil: {
            id: profile.id,
            name: profile.name,
            accessCode: profile.accessCode,
          },
        },
      },
      { status: 201 },
    )
  } catch (error: any) {
    console.error('[movil/qr/scan] POST error:', error)
    return NextResponse.json({ error: 'Error al registrar el QR' }, { status: 500 })
  }
}
