import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { createMovilToken } from '@/lib/movil-auth'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

// Registrar intentos fallidos (sin guardar contraseñas) para poder diagnosticar
async function logFailedLogin(code: string, reason: string, profile?: { id: string; name: string }) {
  try {
    await db.movilAuditLog.create({
      data: {
        action: 'movil_login_fallo',
        entityType: 'movil',
        entityId: '',
        entityName: profile?.name || code.slice(0, 60),
        changes: JSON.stringify({ codigo: code.slice(0, 60), motivo: reason, origen: 'cyj-perf' }),
        performedBy: 'movil',
        profileId: profile?.id || null,
        createdAt: new Date(),
      },
    })
  } catch (logErr) {
    console.error('[movil/login] no se pudo registrar intento fallido:', logErr)
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const rawCode = String(body?.code ?? body?.accessCode ?? '').trim()
    const password = typeof body?.password === 'string' ? body.password : ''

    if (!rawCode) {
      return NextResponse.json({ error: 'Código requerido' }, { status: 400 })
    }

    // Match case-insensitively (UI may send upper/lower)
    const profiles = await db.movilProfile.findMany({
      select: {
        id: true, name: true, accessCode: true, password: true, color: true, icon: true,
        workAreaIds: true, permissions: true, personalId: true, userId: true,
      }
    })
    const codeNorm = rawCode.toUpperCase()
    const profile = profiles.find(p => String(p.accessCode || '').trim().toUpperCase() === codeNorm)

    if (!profile) {
      await logFailedLogin(codeNorm, 'codigo_no_valido')
      return NextResponse.json({ error: 'Código no válido' }, { status: 401 })
    }

    const storedPassword = String(profile.password || '')
    if (storedPassword) {
      // Profile has a password set: require it
      if (!password) {
        await logFailedLogin(codeNorm, 'password_requerida', profile)
        return NextResponse.json({ error: 'Contraseña requerida', needsPassword: true }, { status: 401 })
      }
      if (password !== storedPassword) {
        await logFailedLogin(codeNorm, 'password_incorrecta', profile)
        return NextResponse.json({ error: 'Contraseña incorrecta', needsPassword: true }, { status: 401 })
      }
    }

    const { token, expira } = createMovilToken(profile.id)

    // Registrar el ingreso (quién entró y con qué código), sin bloquear el login si falla
    const ingresoAt = new Date()
    try {
      await db.movilAuditLog.create({
        data: {
          action: 'movil_login_ok',
          entityType: 'movil',
          entityId: '',
          entityName: profile.name,
          changes: JSON.stringify({ codigo: profile.accessCode, origen: 'cyj-perf' }),
          performedBy: 'movil',
          profileId: profile.id,
          createdAt: ingresoAt,
        },
      })
    } catch (logErr) {
      console.error('[movil/login] no se pudo registrar ingreso:', logErr)
    }

    return NextResponse.json({
      token,
      expira,
      ingreso: {
        at: ingresoAt.toISOString(),
        nombre: profile.name,
        codigo: profile.accessCode,
      },
      perfil: {
        id: profile.id,
        name: profile.name,
        accessCode: profile.accessCode,
        color: profile.color,
        icon: profile.icon,
        workAreaIds: profile.workAreaIds,
        permissions: profile.permissions,
        personalId: profile.personalId,
      }
    })
  } catch (error: any) {
    console.error('[movil/login] error:', error)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}
