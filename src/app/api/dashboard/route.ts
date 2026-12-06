/**
 * API Dashboard - Sistema CYJ Condominios
 *
 * Dashboard con métricas de los módulos activos:
 * - Personal, Activos, Caja Chica
 * - Órdenes de Trabajo (con estados y aprobaciones)
 * - Solicitudes de Compra (reemplaza a Propiedades/Unidades)
 * - Cumplimiento Legal
 *
 * OPTIMIZACIÓN DE LATENCIA:
 * Antes: 18 queries SECENCIALES (cada una espera la anterior, son ~18
 * round-trips a la DB ≈ 0.6-1s solo de red en Neon/Vercel.
 * Ahora:
 *  - 1 única query SQL (subselects) para todos los contadores/sumas/agrupados.
 *  - 1 $transaction con las 5 consultas "de detalle" (executa sobre la misma
 *    conexión, sin saturar el pool connection_limit=1).
 * Resultado: ~6 round-trips -> y los contadores en 1. Reducción ~60-80%.
 */

import { NextResponse } from 'next/server'
import { db, withRetry, pgQuery } from '@/lib/db'
import { getCurrentSession } from '@/lib/auth'
import { apiError, handlePrismaError } from '@/lib/api-helpers'
import { getListCache, setListCache } from '@/lib/list-cache'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

interface DashboardStatsRow {
  [key: string]: unknown
}

// GET - Dashboard stats (requiere auth)
export async function GET() {
  const session = await getCurrentSession();
  if (!session) return apiError('No autenticado', 401);

  // Caché corta (10 s): el dashboard es global y se invalida con cada escritura.
  const cacheKey = 'dash|global'
  const cached = getListCache<any>(cacheKey)
  if (cached) {
    return NextResponse.json(cached, { headers: { 'X-Cache': 'HIT' } })
  }

  try {
    // ─────────────────────────────────────────────────────────────
    // OPTIMIZACIÓN: UNA SOLA QUERY (1 round-trip a Neon) para TODO.
    // Antes: 1 query de contadores + 5 queries en transacción secuencial
    // (~6 RT ≈ 1.3-1.6s con latencia Chile us-east-2). Ahora los arrays de
    // detalle viajan como JSON agregado en subselects del mismo SELECT.
    // ─────────────────────────────────────────────────────────────
    // P17: pg nativo (1 round-trip; Prisma+pgbouncer multiplicaba la latencia)
    const sqlDashboard = `
      SELECT
        (SELECT COUNT(*) FROM "Personal") AS "total_personal",
        (SELECT COUNT(*) FROM "Activo") AS "total_activos",
        (SELECT COALESCE(SUM("valorActual"), 0) FROM "Activo") AS "valor_activos",
        (SELECT saldo FROM "CajaChica" ORDER BY "createdAt" LIMIT 1) AS "saldo_caja",
        (SELECT "saldoInicial" FROM "CajaChica" ORDER BY "createdAt" LIMIT 1) AS "saldo_inicial_caja",
        (SELECT COUNT(*) FROM "CentroCostoMaster") AS "total_centros",
        (SELECT COUNT(*) FROM "OrdenTrabajo" WHERE estado = 'Completado') AS "ot_completadas",
        (SELECT COUNT(*) FROM "OrdenTrabajo" WHERE estado = 'Pendiente') AS "ot_pendientes",
        (SELECT COUNT(*) FROM "OrdenTrabajo" WHERE estado = 'En Progreso') AS "ot_en_progreso",
        (SELECT COUNT(*) FROM "OrdenTrabajo"
          WHERE estado = 'Completado'
            AND ("estadoAprobacion" = 'Pendiente' OR "estadoAprobacion" = '' OR "estadoAprobacion" IS NULL)
        ) AS "ot_pendientes_aprobacion",
        (SELECT COUNT(*) FROM "OrdenTrabajo"
         WHERE estado = 'Completado' AND "estadoAprobacion" = 'Aprobada') AS "ot_aprobadas",
        (SELECT COUNT(*) FROM "OrdenTrabajo"
         WHERE estado = 'Completado' AND "estadoAprobacion" = 'Rechazada') AS "ot_rechazadas",
        (SELECT COUNT(*) FROM "SolicitudCompra") AS "sc_total",
        (SELECT COUNT(*) FROM "SolicitudCompra" WHERE estado = 'Solicitado') AS "sc_solicitadas",
        (SELECT COUNT(*) FROM "SolicitudCompra" WHERE estado = 'En Proceso') AS "sc_en_proceso",
        (SELECT COUNT(*) FROM "SolicitudCompra" WHERE estado = 'Comprado') AS "sc_compradas",
        (SELECT COUNT(*) FROM "SolicitudCompra" WHERE estado = 'Rechazado') AS "sc_rechazadas",
        (SELECT COALESCE(SUM("totalEstimado"), 0) FROM "SolicitudCompra") AS "sc_monto_total",
        (SELECT COALESCE(json_agg(x), '[]'::json)::text FROM (
          SELECT o."id", o."otNum", o."titulo", o."tipo", o."prioridad", o."estado", o."ubicacion",
                 o."fechaInicio", o."fechaLimite", o."fechaInicioReal", o."fechaFinReal",
                 o."costoEstimado", o."costoReal", o."progreso", o."descripcion",
                 o."estadoAprobacion", o."createdAt", o."updatedAt",
                 json_build_object('id', p."id", 'nombre', p."nombre") AS "propiedad",
                 json_build_object('id', a."id", 'nombre', a."nombre", 'cargo', a."cargo") AS "asignado",
                 json_build_object('id', c."id", 'codigo', c."codigo", 'nombre', c."nombre") AS "centroCosto"
          FROM "OrdenTrabajo" o
          LEFT JOIN "Propiedad" p ON p."id" = o."propiedadId"
          LEFT JOIN "Personal" a ON a."id" = o."asignadoId"
          LEFT JOIN "CentroCostoMaster" c ON c."id" = o."centroCostoId"
          ORDER BY o."createdAt" DESC LIMIT 6
        ) x) AS "recent_ot",
        (SELECT COALESCE(json_agg(x), '[]'::json)::text FROM (
          SELECT "id", "codigo", "titulo", "estado", "prioridad", "totalEstimado",
                 "emailEnviado", "createdAt", "origenCodigo"
          FROM "SolicitudCompra" ORDER BY "createdAt" DESC LIMIT 5
        ) x) AS "sc_recent",
        (SELECT COALESCE(json_agg(x), '[]'::json)::text FROM (
          SELECT "id", "titulo", "estado", "cumple", "fechaVencimiento", "categoriaId"
          FROM "DocumentoCumplimiento"
        ) x) AS "documentos",
        (SELECT COALESCE(
           (SELECT to_json(r)::text FROM (SELECT * FROM "ResumenCumplimiento" LIMIT 1) r),
           'null'
         )) AS "resumen",
        (SELECT COALESCE(json_agg(cc), '[]'::json)::text FROM "CentroCostoMaster" cc) AS "centros"
    `
    let row: any[] = []
    try {
      row = await pgQuery<any[]>(sqlDashboard)
    } catch (pgErr: any) {
      console.warn('[Dashboard] pg nativo falló, usando Prisma:', pgErr.message?.slice(0, 100))
      row = await withRetry(() => db.$queryRawUnsafe<any[]>(sqlDashboard))
    }

    const s: any = row[0] ?? {};
    const num = (v: unknown): number => (v === null || v === undefined) ? 0 : Number(v);
    const parseJson = (v: string | null | undefined, fallback: any = []): any => {
      try { return v ? JSON.parse(v) : fallback; } catch { return fallback; }
    };

    const recentOT: any[] = parseJson(s.recent_ot);
    const scRecent: any[] = parseJson(s.sc_recent);
    const documentosCumplimiento: any[] = parseJson(s.documentos);
    const resumenCumplimiento: any = parseJson(s.resumen, null);
    const centros: any[] = parseJson(s.centros);

    // Stats principales (misma forma de respuesta que antes — sin breaking changes)
    const stats = {
      totalPersonal: num(s.total_personal),
      totalActivos: num(s.total_activos),
      valorActivos: num(s.valor_activos),
      saldoCaja: num(s.saldo_caja),
      saldoInicialCaja: num(s.saldo_inicial_caja),
      otPendientes: num(s.ot_pendientes),
      otEnProgreso: num(s.ot_en_progreso),
      otCompletadas: num(s.ot_completadas),
      otPendientesAprobacion: num(s.ot_pendientes_aprobacion),
      otAprobadas: num(s.ot_aprobadas),
      otRechazadas: num(s.ot_rechazadas),
      // Solicitudes de Compra (reemplaza a Propiedades/Unidades)
      scTotal: num(s.sc_total),
      scSolicitadas: num(s.sc_solicitadas),
      scEnProceso: num(s.sc_en_proceso),
      scCompradas: num(s.sc_compradas),
      scRechazadas: num(s.sc_rechazadas),
      scMontoTotal: num(s.sc_monto_total),
    };

    // Solicitudes de Compra recientes (reemplaza a "Estado de Propiedades")
    const solicitudesRecientes = scRecent;

    // Centros de costo (sin gastos, que fueron eliminados)
    const centrosConGasto = centros.map(cc => ({
      ...cc,
      gastado: 0,
      disponible: cc.presupuestoMens || 0,
      porcentaje: 0,
    }));

    // Cumplimiento Legal
    const hoy = new Date();
    const en30Dias = new Date();
    en30Dias.setDate(en30Dias.getDate() + 30);

    const docsVencidos = documentosCumplimiento.filter(c =>
      c.estado !== 'Aprobado' &&
      c.fechaVencimiento &&
      new Date(c.fechaVencimiento) < hoy
    );

    const docsPorVencer = documentosCumplimiento.filter(c => {
      if (c.estado === 'Aprobado' || !c.fechaVencimiento) return false;
      const fechaVen = new Date(c.fechaVencimiento);
      return fechaVen >= hoy && fechaVen <= en30Dias;
    });

    const cumplimientoStats = {
      total: resumenCumplimiento?.totalRequisitos ?? documentosCumplimiento.length,
      completados: resumenCumplimiento?.requisitosCumplidos ??
        documentosCumplimiento.filter(c => c.estado === 'Aprobado' || c.cumple).length,
      pendientes: resumenCumplimiento?.requisitosPendientes ??
        documentosCumplimiento.filter(c => c.estado === 'Pendiente' || c.estado === 'En Revisión').length,
      enProceso: documentosCumplimiento.filter(c => c.estado === 'En Revisión').length,
      vencidos: resumenCumplimiento?.requisitosVencidos ?? docsVencidos.length,
      porVencer: docsPorVencer.length,
      obligatorios: documentosCumplimiento.length,
      opcionales: 0,
      porcentajeGeneral: resumenCumplimiento?.porcentajeGeneral ??
        (documentosCumplimiento.length > 0
          ? Math.round(documentosCumplimiento.filter(c => c.cumple || c.estado === 'Aprobado').length / documentosCumplimiento.length * 100)
          : 0),
      porcentajeLegal: resumenCumplimiento?.porcentajeLegal ?? 0,
      porcentajeReglamentario: resumenCumplimiento?.porcentajeReglamentario ?? 0,
      porcentajeInterno: resumenCumplimiento?.porcentajeInterno ?? 0,
      porcentajeSeguridad: resumenCumplimiento?.porcentajeSeguridad ?? 0,
      alertasActivas: resumenCumplimiento?.alertasActivas ?? 0,
      porCategoria: {
        Legal: documentosCumplimiento
          .filter(c => c.titulo?.toLowerCase().includes('legal') || c.categoriaId?.toLowerCase().includes('legal'))
          .map(c => ({ id: c.id, titulo: c.titulo, fechaVencimiento: c.fechaVencimiento, categoria: 'Legal', estado: c.estado })),
        Seguridad: documentosCumplimiento
          .filter(c => c.titulo?.toLowerCase().includes('seguridad') || c.categoriaId?.toLowerCase().includes('seguridad'))
          .map(c => ({ id: c.id, titulo: c.titulo, fechaVencimiento: c.fechaVencimiento, categoria: 'Seguridad', estado: c.estado })),
        Reglamentario: documentosCumplimiento
          .filter(c => c.titulo?.toLowerCase().includes('reglamento') || c.titulo?.toLowerCase().includes('reglamentario') || c.categoriaId?.toLowerCase().includes('regla'))
          .map(c => ({ id: c.id, titulo: c.titulo, fechaVencimiento: c.fechaVencimiento, categoria: 'Reglamentario', estado: c.estado })),
        Interno: documentosCumplimiento
          .filter(c => c.titulo?.toLowerCase().includes('interno') || c.categoriaId?.toLowerCase().includes('interno'))
          .map(c => ({ id: c.id, titulo: c.titulo, fechaVencimiento: c.fechaVencimiento, categoria: 'Interno', estado: c.estado })),
        Financiero: documentosCumplimiento
          .filter(c => c.titulo?.toLowerCase().includes('financiero') || c.titulo?.toLowerCase().includes('finanzas') || c.categoriaId?.toLowerCase().includes('financ'))
          .map(c => ({ id: c.id, titulo: c.titulo, fechaVencimiento: c.fechaVencimiento, categoria: 'Financiero', estado: c.estado })),
      },
      proximosVencer: docsPorVencer
        .map(c => ({
          id: c.id,
          titulo: c.titulo,
          fechaVencimiento: c.fechaVencimiento,
          categoria: c.categoriaId || 'General',
          estado: c.estado,
        }))
        .sort((a, b) => new Date(a.fechaVencimiento!).getTime() - new Date(b.fechaVencimiento!).getTime())
        .slice(0, 5),
      itemsVencidos: docsVencidos
        .map(c => ({
          id: c.id,
          titulo: c.titulo,
          fechaVencimiento: c.fechaVencimiento,
          categoria: c.categoriaId || 'General',
          estado: c.estado,
        }))
        .sort((a, b) => new Date(b.fechaVencimiento!).getTime() - new Date(a.fechaVencimiento!).getTime())
        .slice(0, 5),
    };

    const payload = {
      stats,
      solicitudesRecientes,
      recentOT,
      centrosConGasto,
      cumplimientoStats,
    };

    setListCache(cacheKey, payload)
    return NextResponse.json(payload, { headers: { 'X-Cache': 'MISS' } });
  } catch (error) {
    return handlePrismaError(error);
  }
}
