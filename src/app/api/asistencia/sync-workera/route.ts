import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentSession } from '@/lib/auth'
import { analizarAsistencia, calcularCiclo4x4Inicio } from '@/lib/asistencia-engine'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

export async function POST(request: NextRequest) {
  const session = await getCurrentSession()
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
  if (session.user.rol !== 'admin' && session.user.rol !== 'supervisor') {
    return NextResponse.json({ error: 'Sin permisos' }, { status: 403 })
  }

  try {
    const body = await request.json()
    const input = Array.isArray(body?.registros) ? body.registros : []
    if (input.length === 0) return NextResponse.json({ error: 'No hay marcaciones para sincronizar' }, { status: 400 })

    const horariosBD = await db.horarioTrabajador.findMany()
    const horarios = horariosBD.map((h) => ({
      nombreTrabajador: h.nombreTrabajador,
      rut: h.rut,
      turno: h.turno,
      tipoTurno: h.tipoTurno,
      lunesInicio: h.lunesInicio, lunesFin: h.lunesFin,
      martesInicio: h.martesInicio, martesFin: h.martesFin,
      miercolesInicio: h.miercolesInicio, miercolesFin: h.miercolesFin,
      juevesInicio: h.juevesInicio, juevesFin: h.juevesFin,
      viernesInicio: h.viernesInicio, viernesFin: h.viernesFin,
      sabadoInicio: h.sabadoInicio, sabadoFin: h.sabadoFin,
      ciclo4x4Inicio: h.ciclo4x4Inicio,
      ciclo4x4Turno: h.ciclo4x4Turno,
    }))
    if (horarios.length === 0) {
      return NextResponse.json({ error: 'No hay horarios configurados. Usa Importar / Horarios para cargarlos primero.' }, { status: 400 })
    }

    const registros = input.map((r: any) => {
      const dt = new Date(r.attendanceDate || r.fechaHora || r.fecha || '')
      const valid = !isNaN(dt.getTime())
      const fecha = valid ? dt.toISOString().slice(0, 10) : String(r.fecha || '').slice(0, 10)
      const hora = valid ? dt.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false }) : String(r.hora || '')
      const nombre = String(r.nombre || `${r.employee?.name || ''} ${r.employee?.lastName || ''}`.trim() || r.employee?.code || 'SIN NOMBRE').trim()
      return {
        rut: r.rut ? String(r.rut) : null,
        nombre,
        departamento: r.departamento || r.employee?.branchOffice?.name || null,
        fechaHora: valid ? dt : new Date(`${fecha}T${hora || '00:00'}:00`),
        fecha,
        hora,
        tipoRegistro: r.tipoRegistro || null,
      }
    }).filter((r: any) => r.fecha >= '2000-01-01' && r.nombre)

    if (registros.length === 0) return NextResponse.json({ error: 'No se encontraron marcaciones válidas' }, { status: 400 })

    const fechas = registros.map((r: any) => r.fecha).sort()
    const fechaDesde = body?.fechaDesde || fechas[0]
    const fechaHasta = body?.fechaHasta || fechas[fechas.length - 1]

    for (const horario of horarios) {
      if (horario.tipoTurno === '4x4') {
        horario.ciclo4x4Inicio = calcularCiclo4x4Inicio(horario as any, registros as any)
      }
    }

    await db.justificacionAsistencia.deleteMany({})
    await db.inasistenciaAtraso.deleteMany({})
    await db.registroAsistenciaReloj.deleteMany({})

    const batchSize = 100
    for (let i = 0; i < registros.length; i += batchSize) {
      const batch = registros.slice(i, i + batchSize)
      await db.registroAsistenciaReloj.createMany({
        data: batch.map((r: any) => ({
          rut: r.rut,
          nombre: r.nombre,
          departamento: r.departamento,
          fechaHora: r.fechaHora,
          fecha: r.fecha,
          hora: r.hora,
          tipoRegistro: r.tipoRegistro,
        })),
      })
    }

    const resultado = analizarAsistencia(horarios as any, registros as any, fechaDesde, fechaHasta)

    for (const inas of resultado.inasistencias) {
      await db.inasistenciaAtraso.create({
        data: {
          nombreTrabajador: inas.nombreTrabajador,
          rut: inas.rut,
          departamento: inas.departamento,
          fecha: inas.fecha,
          diaSemana: inas.diaSemana,
          tipo: inas.tipo,
          horaEsperadaInicio: inas.horaEsperadaInicio,
          horaEsperadaFin: inas.horaEsperadaFin,
          horaRealInicio: inas.horaRealInicio,
          horaRealFin: inas.horaRealFin,
          minutosAtraso: inas.minutosAtraso,
          tipoTurno: inas.tipoTurno,
          estado: 'pendiente',
        },
      })
    }

    return NextResponse.json({
      success: true,
      message: `Sincronización Workera completada. ${resultado.totalTrabajadores} trabajadores analizados.`,
      resumen: {
        totalTrabajadores: resultado.totalTrabajadores,
        totalAtrasos: resultado.totalAtrasos,
        totalAusencias: resultado.totalAusencias,
        totalSalidasTempranas: resultado.totalSalidasTempranas,
        totalDiasPresentes: resultado.totalDiasPresentes,
        fechaDesde, fechaHasta,
        registrosImportados: registros.length,
      },
      resumenPorTrabajador: resultado.resumenPorTrabajador,
    })
  } catch (error) {
    console.error('Error sync workera asistencia:', error)
    return NextResponse.json({ error: 'Error al sincronizar: ' + (error as Error).message }, { status: 500 })
  }
}
