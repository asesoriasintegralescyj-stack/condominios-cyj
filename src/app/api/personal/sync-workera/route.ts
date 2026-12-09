import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentSession } from '@/lib/auth'
import { apiError } from '@/lib/api-helpers'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

async function getWorkeraCreds() {
  const rows = await db.configuracion.findMany({ where: { clave: { in: ['workera_api_user', 'workera_api_key'] } } })
  const map = Object.fromEntries(rows.map(r => [r.clave, r.valor]))
  const apiUser = (map['workera_api_user'] || process.env.WORKERA_API_USER || '').trim()
  const apiKey = (map['workera_api_key'] || process.env.WORKERA_API_KEY || '').trim()
  return { apiUser, apiKey }
}

async function fetchWorkera(endpoint: string, params: Record<string, string>, apiUser: string, apiKey: string) {
  const qs = new URLSearchParams(params).toString()
  const url = `https://workera.com/apiClient/v1/${endpoint}${qs ? `?${qs}` : ''}`
  const res = await fetch(url, { headers: { 'API_USER': apiUser, 'API_KEY': apiKey, 'Accept': 'application/json' }, cache: 'no-store' })
  const text = await res.text()
  if (!res.ok) throw new Error(`Workera ${res.status}: ${text.slice(0, 200)}`)
  return JSON.parse(text)
}

export async function POST() {
  const session = await getCurrentSession()
  if (!session) return apiError('No autenticado', 401)
  if (session.user.rol !== 'admin' && session.user.rol !== 'supervisor') return apiError('Sin permisos', 403)

  try {
    const { apiUser, apiKey } = await getWorkeraCreds()
    if (!apiUser || !apiKey) return apiError('Credenciales Workera no configuradas', 400)

    let page = 1
    let totalPages = 1
    const all: any[] = []
    while (page <= totalPages && page <= 80) {
      const result = await fetchWorkera('employee', { page: String(page) }, apiUser, apiKey)
      const data = Array.isArray(result?.data) ? result.data : []
      all.push(...data)
      totalPages = Number(result?.totalPages || 1)
      page++
    }

    let created = 0
    let updated = 0
    let markedInactive = 0
    const activeRuts = new Set<string>()
    const activeNames = new Set<string>()

    for (const emp of all) {
      const st = String(emp.employeeStatus || '').toUpperCase()
      const nombre = `${emp.name || ''} ${emp.lastName || ''}`.trim()
      const rut = String(emp.identification || emp.code || '').trim() || ''
      if (!nombre) continue
      const cargo = emp.positionName || emp.departmentName || null
      const email = emp.corporateMail || emp.email || null
      const isActive = st.startsWith('ACT')
      const estado = isActive ? 'Activo' : 'Inactivo'
      if (isActive) { if (rut) activeRuts.add(rut); activeNames.add(nombre.toLowerCase()) }

      const existing = rut
        ? await db.personal.findFirst({ where: { rut } })
        : await db.personal.findFirst({ where: { nombre } })

      if (existing) {
        await db.personal.update({
          where: { id: existing.id },
          data: { nombre, rut: rut || existing.rut, cargo: cargo || existing.cargo, email: email || existing.email, estado },
        })
        updated++
      } else {
        await db.personal.create({ data: { nombre, rut: rut || null, cargo, email, estado } as any })
        created++
      }
    }

    // No eliminar: marcar como Inactivo a quienes no vienen activos en Workera (solo si tienen rut/nombre matchable)
    const existingAll = await db.personal.findMany()
    for (const p of existingAll) {
      const rut = String(p.rut || '').trim()
      const nameKey = String(p.nombre || '').trim().toLowerCase()
      const isActiveInWorkera = (rut && activeRuts.has(rut)) || (nameKey && activeNames.has(nameKey))
      if (!isActiveInWorkera && p.estado !== 'Inactivo') {
        await db.personal.update({ where: { id: p.id }, data: { estado: 'Inactivo' } })
        markedInactive++
      }
    }

    return NextResponse.json({ ok: true, message: `Sincronización Workera: ${created} creados, ${updated} actualizados, ${markedInactive} marcados como inactivos (no eliminados). Total Workera: ${all.length}`, created, updated, markedInactive, total: all.length })
  } catch (error: any) {
    console.error('Error sync personal workera:', error)
    return NextResponse.json({ error: error.message || 'Error al sincronizar personal' }, { status: 500 })
  }
}
