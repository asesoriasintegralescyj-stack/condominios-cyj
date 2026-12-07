import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentSession, hasPermission } from '@/lib/auth'
import { apiError, handlePrismaError } from '@/lib/api-helpers'
import { generarCorrelativo } from '@/lib/utils'
import { backupProyectoToDrive } from '@/lib/backup-helpers'
import { runOnce } from '@/lib/schema-guard'
import { pgQuery } from '@/lib/db'
import { getProyectosListCache, setProyectosListCache, clearProyectosListCache } from '@/lib/proyectos-cache'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const CONDOMINIO_ID = 'cmo9f3x7j0000ktyeb0rzhwt9'

/**
 * Auto-migra la tabla Proyecto agregando columnas faltantes.
 * Se ejecuta una sola vez (las columnas se verifican antes de agregar).
 */
async function ensureColumns() {
  const cols: { name: string; type: string }[] = [
    { name: 'driveFolderId', type: 'TEXT' },
    { name: 'driveData', type: 'TEXT' },
  ]
  try {
    const rows = await pgQuery<{ column_name: string | null; index_name: string | null }>(
      `SELECT column_name::text AS column_name, null::text AS index_name
         FROM information_schema.columns WHERE table_name='Proyecto'
      UNION ALL
      SELECT null::text, indexname::text FROM pg_indexes WHERE indexname='Proyecto_driveFolderId_idx'`
    )
    const colSet = new Set(rows.map(r => r.column_name).filter(Boolean) as string[])
    const idxSet = new Set(rows.map(r => r.index_name).filter(Boolean) as string[])

    for (const col of cols) {
      if (!colSet.has(col.name)) {
        try {
          await pgQuery(`ALTER TABLE "Proyecto" ADD COLUMN "${col.name}" ${col.type}`)
          console.log(`[ensureColumns] Columna ${col.name} agregada a Proyecto`)
        } catch (e: any) {
          if (!/already exists/i.test(String(e?.message))) {
            console.warn(`[ensureColumns] Error con ${col.name}:`, e?.message)
          }
        }
      }
    }

    if (!idxSet.has('Proyecto_driveFolderId_idx')) {
      try {
        await pgQuery(`CREATE INDEX "Proyecto_driveFolderId_idx" ON "Proyecto"("driveFolderId")`)
        console.log(`[ensureColumns] Índice Proyecto_driveFolderId_idx creado`)
      } catch { /* ignore */ }
    }
  } catch (e) {
    console.warn('[ensureColumns Proyecto] Falló catalogación pg, sin cambios:', (e as any)?.message)
  }
}

// Tipo para los recursos relacionados
type MaterialInput = { descripcion: string; cantidad: number; unidad: string; precioUnit: number; total: number; linkCompra?: string }
type HerramientaInput = { nombre: string; cantidad: number }
type TareaInput = { descripcion: string; cantidad: number; estado: string }
type PersonalInput = { nombre: string; tipo: string; cantidad: number; precioUnit: number; total: number }
type DocumentoInput = { nombre: string; tipo: string; descripcion: string; archivo: string; fechaDoc: string }

// Limpia base64 de fotos y cotizaciones para la vista de lista
function stripBase64(proyecto: any) {
  if (!proyecto) return proyecto
  let fotosAntesCount = 0
  let fotosDespuesCount = 0
  let cotizacionesCount = 0

  try {
    if (proyecto.fotosAntes) {
      const arr = JSON.parse(proyecto.fotosAntes)
      fotosAntesCount = Array.isArray(arr) ? arr.length : 0
    }
  } catch { /* noop */ }
  try {
    if (proyecto.fotosDespues) {
      const arr = JSON.parse(proyecto.fotosDespues)
      fotosDespuesCount = Array.isArray(arr) ? arr.length : 0
    }
  } catch { /* noop */ }
  try {
    if (proyecto.cotizaciones) {
      const arr = JSON.parse(proyecto.cotizaciones)
      cotizacionesCount = Array.isArray(arr) ? arr.length : 0
    }
  } catch { /* noop */ }

  return {
    ...proyecto,
    fotosAntes: undefined,
    fotosDespues: undefined,
    cotizaciones: undefined,
    // La lista no trae el base64: el SQL ya entrega los flags sin leer la columna.
    tieneFotosAntes: proyecto.tieneFotosAntes ?? fotosAntesCount > 0,
    tieneFotosDespues: proyecto.tieneFotosDespues ?? fotosDespuesCount > 0,
    tieneCotizaciones: proyecto.tieneCotizaciones ?? cotizacionesCount > 0,
    fotosAntesCount,
    fotosDespuesCount,
    cotizacionesCount,
  }
}

// GET - List all proyectos
export async function GET(request: NextRequest) {
  const session = await getCurrentSession()
  if (!session) return apiError('No autenticado', 401)
  if (session.user.rol !== 'admin' && !hasPermission(session.user.rol, 'proyectos.ver', session.userPermisos)) {
    return apiError('Sin permisos', 403)
  }
  try {
    // Auto-migrar columnas faltantes (idempotente, cacheada por proceso: 1 ejecución en vez de ~5 round-trips por request)
    await runOnce('schema:proyecto', ensureColumns)

    const searchParams = request.nextUrl.searchParams
    const search = searchParams.get('search') || ''
    const detail = searchParams.get('detail') === 'true'
    const filterCodigo = searchParams.get('codigo') || ''

    // Ensure otsVinculadas/scsVinculadas columns exist BEFORE any query (cacheado por proceso)
    try {
      await runOnce('schema:proyecto-vinc', async () => {
        const rows = await pgQuery<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns WHERE table_name='Proyecto' AND column_name IN ('otsVinculadas','scsVinculadas')`
        )
        const have = new Set(rows.map(r => r.column_name))
        for (const col of ['otsVinculadas', 'scsVinculadas']) {
          if (!have.has(col)) {
            try {
              await pgQuery(`ALTER TABLE "Proyecto" ADD COLUMN "${col}" TEXT`)
              console.log(`[Proyectos] Columna ${col} agregada a Proyecto`)
            } catch (e: any) {
              if (!/already exists/i.test(String(e?.message))) throw e
            }
          }
        }
      })
    } catch (e) {
      console.warn('[Proyectos] Error asegurando columnas otsVinculadas/scsVinculadas:', e)
      // Si falló el ALTER pero la columna ya existe, no bloquear requests
      try {
        await db.$queryRawUnsafe(`SELECT "otsVinculadas", "scsVinculadas" FROM "Proyecto" LIMIT 1`)
      } catch (e2) {
        console.warn('[Proyectos] Columnas de vinculacion realmente faltantes:', (e2 as any)?.message)
      }
    }

    // Filtrar por condominio (incluye proyectos sin condominioId asignado)
    const where: any = {
      OR: [{ condominioId: CONDOMINIO_ID }, { condominioId: null }],
    }

    if (search) {
      where.AND = [
        {
          OR: [
            { nombre: { contains: search } },
            { estado: { contains: search } },
            { categoria: { contains: search } },
            { sector: { contains: search } },
            { responsable: { contains: search } },
          ],
        },
      ]
    }
    if (filterCodigo) {
      where.AND = [
        ...(where.AND || []),
        OR: [
          { codigo: { contains: filterCodigo } },
        ],
      ]
    }

    if (detail) {
      // Modo detalle: incluir todas las relaciones (para vista de detalle)
      // NOTA: usamos include, que trae TODOS los campos escalares incluyendo otsVinculadas/scsVinculadas
      // Si las columnas no existen (migration fallida), usamos fallback sin vinculacion
      let proyectosRaw: any[]
      try {
        proyectosRaw = await db.proyecto.findMany({
          where,
          include: {
            materiales: true,
            herramientas: true,
            tareas: true,
            personal: true,
            documentos: true,
            centroCosto: { select: { id: true, codigo: true, nombre: true } },
          },
          orderBy: { createdAt: 'desc' },
        })
      } catch (detailErr: any) {
        // Si falla por columnas faltantes, hacer query sin depender de ellas
        console.warn('[Proyectos] Detail query failed, trying fallback:', detailErr?.message)
        proyectosRaw = await db.proyecto.findMany({
          where,
          select: {
            id: true, codigo: true, nombre: true, categoria: true, estado: true,
            ubicacion: true, fechaInicio: true, fechaFin: true, presProg: true,
            presUsado: true, avance: true, descripcion: true, notas: true,
            createdAt: true, updatedAt: true, sector: true, tipoReparacion: true,
            tipoTrabajo: true, prioridad: true, estadoAprobacion: true,
            responsable: true, responsableExterno: true, tiempoEstimado: true,
            monto: true, fechaInicioReal: true, fechaFinReal: true, comentarios: true,
            centroCostoId: true, condominioId: true, fotosAntes: true, fotosDespues: true,
            cotizaciones: true, driveFolderId: true, driveData: true,
            centroCosto: { select: { id: true, codigo: true, nombre: true } },
            materiales: true, herramientas: true, tareas: true, personal: true, documentos: true,
          },
          orderBy: { createdAt: 'desc' },
        })
      }

      // Vinculacion OT/SC: cache (otsVinculadas/scsVinculadas) + búsqueda en tiempo real
      try {
        const ids = proyectosRaw.map((p: any) => p.id)
        if (ids.length > 0) {
          // 1. Leer cache de vinculacion
          const vincData = await db.$queryRawUnsafe<{ id: string; otsVinculadas: string | null; scsVinculadas: string | null }[]>(
            `SELECT "id", "otsVinculadas", "scsVinculadas" FROM "Proyecto" WHERE "id" = ANY($1::text[])`,
            ids
          )
          const vincMap = new Map(vincData.map(v => [v.id, v]))

          // 2. Para proyectos sin cache, buscar OTs/SCs por origenTipo/origenId en tiempo real
          const idsWithoutOTCache: string[] = []
          const idsWithoutSCCache: string[] = []
          for (const p of proyectosRaw) {
            const v = vincMap.get(p.id)
            const hasOTCache = v?.otsVinculadas && v.otsVinculadas !== '[]' && v.otsVinculadas !== 'null'
            const hasSCCache = v?.scsVinculadas && v.scsVinculadas !== '[]' && v.scsVinculadas !== 'null'
            p.otsVinculadas = v?.otsVinculadas ?? null
            p.scsVinculadas = v?.scsVinculadas ?? null
            if (!hasOTCache) idsWithoutOTCache.push(p.id)
            if (!hasSCCache) idsWithoutSCCache.push(p.id)
          }

          // 3. Buscar OTs vinculadas por origenTipo='Proyecto' en OrdenTrabajo
          if (idsWithoutOTCache.length > 0) {
            try {
              const otsRealtime = await db.$queryRawUnsafe<{ origenId: string; id: string; otNum: string; titulo: string; estado: string; createdAt: string }[]>(
                `SELECT "origenId", "id", "otNum", "titulo", "estado", "createdAt" FROM "OrdenTrabajo" WHERE "origenTipo" = 'Proyecto' AND "origenId" = ANY($1::text[])`,
                idsWithoutOTCache
              )
              // Agrupar por proyecto y actualizar
              const otByProject = new Map<string, any[]>()
              for (const ot of otsRealtime) {
                if (!otByProject.has(ot.origenId)) otByProject.set(ot.origenId, [])
                otByProject.get(ot.origenId)!.push({ id: ot.id, otNum: ot.otNum, titulo: ot.titulo, estado: ot.estado, createdAt: ot.createdAt })
              }
              for (const p of proyectosRaw) {
                const ots = otByProject.get(p.id)
                if (ots && ots.length > 0) {
                  p.otsVinculadas = JSON.stringify(ots)
                }
              }
            } catch (otErr: any) {
              console.warn('[Proyectos] Búsqueda realtime OTs falló:', otErr?.message)
            }
          }

          // 4. Buscar SCs vinculadas por origenTipo='Proyecto' en SolicitudCompra
          if (idsWithoutSCCache.length > 0) {
            try {
              const scsRealtime = await db.$queryRawUnsafe<{ origenId: string; id: string; codigo: string; titulo: string; estado: string; createdAt: string }[]>(
                `SELECT "origenId", "id", "codigo", "titulo", "estado", "createdAt" FROM "SolicitudCompra" WHERE "origenTipo" = 'Proyecto' AND "origenId" = ANY($1::text[])`,
                idsWithoutSCCache
              )
              const scByProject = new Map<string, any[]>()
              for (const sc of scsRealtime) {
                if (!scByProject.has(sc.origenId)) scByProject.set(sc.origenId, [])
                scByProject.get(sc.origenId)!.push({ id: sc.id, codigo: sc.codigo, titulo: sc.titulo, estado: sc.estado, createdAt: sc.createdAt })
              }
              for (const p of proyectosRaw) {
                const scs = scByProject.get(p.id)
                if (scs && scs.length > 0) {
                  p.scsVinculadas = JSON.stringify(scs)
                }
              }
            } catch (scErr: any) {
              console.warn('[Proyectos] Búsqueda realtime SCs falló:', scErr?.message)
            }
          }
        }
      } catch (vincErr: any) {
        console.warn('[Proyectos] No se pudo obtener vinculacion OT/SC (detail):', vincErr?.message)
        for (const p of proyectosRaw) {
          if (!('otsVinculadas' in p)) p.otsVinculadas = null
          if (!('scsVinculadas' in p)) p.scsVinculadas = null
        }
      }

      return NextResponse.json(proyectosRaw)
    }

    // Modo listado: UNA SOLA QUERY (1 round-trip).
    // - Antes: findMany (+1-2 statements de include/counts) + 3 queries de vinculacion
    //   (~6 RT ≈ 1.6-3s a Neon). Ahora todo va como JSON envelope en 1 statement.
    // - fotosAntes/fotosDespues/cotizaciones incluidas (JSON strings livianas) para stripBase64.
    // - otsVinculadas/scsVinculadas calculadas en tiempo real como subconsultas (sin cache).
    const conditions: string[] = [`("p"."condominioId" = $1 OR "p"."condominioId" IS NULL)`]
    const params: any[] = [CONDOMINIO_ID]
    if (search) {
      conditions.push(`("p"."nombre" ILIKE $2 OR "p"."estado" ILIKE $2 OR "p"."categoria" ILIKE $2 OR "p"."sector" ILIKE $2 OR "p"."responsable" ILIKE $2)`)
      params.push(`%${search}%`)
    }
    const whereSql = conditions.join(' AND ')

    // Caché en memoria de 60s: la 2ª carga del módulo es casi instantánea
    const cacheKey = `list:${search}`
    const cached = getProyectosListCache(cacheKey)
    if (cached) return NextResponse.json(cached)

    // Con node-postgres directo (motor Prisma muestra +2s con este shape de query vía pgbouncer).
    // Si la query directa falla (schema drift), el bloque de fallback Prisma de abajo la reemplaza.
    let sqlRows: Record<string, string | null>[] = []
    try {
      sqlRows = await pgQuery<Record<string, string | null>>(`
      SELECT json_build_object(
        'id', p."id",
        'codigo', p."codigo",
        'nombre', p."nombre",
        'categoria', p."categoria",
        'estado', p."estado",
        'ubicacion', p."ubicacion",
        'fechaInicio', p."fechaInicio",
        'fechaFin', p."fechaFin",
        'presProg', p."presProg",
        'presUsado', p."presUsado",
        'avance', p."avance",
        'descripcion', p."descripcion",
        'notas', p."notas",
        'createdAt', to_char(p."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'updatedAt', to_char(p."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'sector', p."sector",
        'tipoReparacion', p."tipoReparacion",
        'tipoTrabajo', p."tipoTrabajo",
        'prioridad', p."prioridad",
        'estadoAprobacion', p."estadoAprobacion",
        'responsable', p."responsable",
        'responsableExterno', p."responsableExterno",
        'tiempoEstimado', p."tiempoEstimado",
        'monto', p."monto",
        'fechaInicioReal', p."fechaInicioReal",
        'fechaFinReal', p."fechaFinReal",
        'comentarios', p."comentarios",
        'centroCostoId', p."centroCostoId",
        'centroCosto', CASE WHEN cc."id" IS NULL THEN NULL ELSE json_build_object('id', cc."id", 'codigo', cc."codigo", 'nombre', cc."nombre") END,
        'tieneFotosAntes', (p."fotosAntes" IS NOT NULL),
        'tieneFotosDespues', (p."fotosDespues" IS NOT NULL),
        'tieneCotizaciones', (p."cotizaciones" IS NOT NULL),
        'otsVinculadas', (SELECT COALESCE(json_agg(ot), '[]'::json)::text FROM (
            SELECT ot."id", ot."otNum", ot."titulo", ot."estado",
                   to_char(ot."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"
            FROM "OrdenTrabajo" ot WHERE ot."origenTipo" = 'Proyecto' AND ot."origenId" = p."id"
            ORDER BY ot."createdAt" ASC
          ) ot),
        'scsVinculadas', (SELECT COALESCE(json_agg(sc), '[]'::json)::text FROM (
            SELECT sc."id", sc."codigo", sc."titulo", sc."estado",
                   to_char(sc."createdAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"
            FROM "SolicitudCompra" sc WHERE sc."origenTipo" = 'Proyecto' AND sc."origenId" = p."id"
            ORDER BY sc."createdAt" ASC
          ) sc),
        '_count', json_build_object(
          'materiales', (SELECT COUNT(*)::int FROM "ProyectoMaterial" m WHERE m."proyectoId" = p."id"),
          'herramientas', (SELECT COUNT(*)::int FROM "ProyectoHerramienta" h WHERE h."proyectoId" = p."id"),
          'tareas', (SELECT COUNT(*)::int FROM "ProyectoTarea" t WHERE t."proyectoId" = p."id"),
          'personal', (SELECT COUNT(*)::int FROM "ProyectoPersonal" pe WHERE pe."proyectoId" = p."id"),
          'documentos', (SELECT COUNT(*)::int FROM "ProyectoDocumento" d WHERE d."proyectoId" = p."id")
        )
      )::text AS "js"
      FROM "Proyecto" p
      LEFT JOIN "CentroCostoMaster" cc ON cc."id" = p."centroCostoId"
      WHERE ${whereSql}
      ORDER BY p."createdAt" DESC
    `, params)
    } catch (sqlErr: any) {
      console.warn('[Proyectos] Query directa falló (drift?), usando fallback Prisma:', sqlErr?.message?.slice(0, 120))
    }

    const proyectosRaw: any[] = sqlRows
      .map(r => { try { return r.js ? JSON.parse(r.js) : null } catch { return null } })
      .filter(Boolean)

    // Fallback Prisma si la query directa falló o la tabla está vacía por drift
    if (sqlRows.length === 0) {
      const fallbackRaw = await db.proyecto.findMany({
        where: search
          ? {
              AND: [
                { OR: [{ condominioId: CONDOMINIO_ID }, { condominioId: null }] },
                { OR: [{ nombre: { contains: search } }, { estado: { contains: search } }, { categoria: { contains: search } }, { sector: { contains: search } }, { responsable: { contains: search } }] },
              ],
            }
          : { OR: [{ condominioId: CONDOMINIO_ID }, { condominioId: null }] },
        select: {
          id: true, codigo: true, nombre: true, categoria: true, estado: true, ubicacion: true,
          fechaInicio: true, fechaFin: true, presProg: true, presUsado: true, avance: true,
          descripcion: true, notas: true, createdAt: true, updatedAt: true, sector: true,
          tipoReparacion: true, tipoTrabajo: true, prioridad: true, estadoAprobacion: true,
          responsable: true, responsableExterno: true, tiempoEstimado: true, monto: true,
          fechaInicioReal: true, fechaFinReal: true, comentarios: true, centroCostoId: true,
          centroCosto: { select: { id: true, codigo: true, nombre: true } },
          otsVinculadas: true, scsVinculadas: true,
          _count: { select: { materiales: true, herramientas: true, tareas: true, personal: true, documentos: true } },
        },
        orderBy: { createdAt: 'desc' },
      })
      proyectosRaw.push(...fallbackRaw)

      // Flags de fotos/cotizaciones sin traer el base64 (fallback rara vez usado)
      try {
        const ids = fallbackRaw.map((p: any) => p.id)
        if (ids.length > 0) {
          const flags = await pgQuery<{ id: string; fa: boolean; fd: boolean; cot: boolean }>(
            `SELECT "id", ("fotosAntes" IS NOT NULL) AS fa, ("fotosDespues" IS NOT NULL) AS fd, ("cotizaciones" IS NOT NULL) AS cot
             FROM "Proyecto" WHERE "id" = ANY($1::text[])`,
            [ids]
          )
          const map = new Map(flags.map(f => [f.id, f]))
          for (const p of fallbackRaw as any[]) {
            const f = map.get(p.id)
            if (f) { p.tieneFotosAntes = f.fa; p.tieneFotosDespues = f.fd; p.tieneCotizaciones = f.cot }
          }
        }
      } catch { /* si falla, los flags quedan en false; la lista sigue funcionando */ }
    }

    // En la vista de lista, ocultamos base64 pesados
    const proyectos = proyectosRaw.map((p) => stripBase64(p))
    setProyectosListCache(cacheKey, proyectos)
    return NextResponse.json(proyectos)
  } catch (error) {
    console.error('Error fetching proyectos:', error)
    return handlePrismaError(error)
  }
}

// POST - Create new proyecto
export async function POST(request: NextRequest) {
  const session = await getCurrentSession()
  if (!session) return apiError('No autenticado', 401)
  if (session.user.rol !== 'admin' && !hasPermission(session.user.rol, 'proyectos.crear', session.userPermisos)) {
    return apiError('Sin permisos', 403)
  }
  try {
    // Auto-migrar columnas faltantes (idempotente, cacheada por proceso)
    await runOnce('schema:proyecto', ensureColumns)
    // Invalidar caché del listado (nuevo proyecto)
    clearProyectosListCache()

    const data = await request.json()

    // Extract resources from data
    const {
      materiales,
      herramientas,
      tareas,
      personal,
      documentos,
      ...proyectoData
    } = data

    // Serializar fotos y cotizaciones (si vienen como arrays, convertir a JSON string)
    const fotosAntes =
      proyectoData.fotosAntes === undefined || proyectoData.fotosAntes === null
        ? null
        : typeof proyectoData.fotosAntes === 'string'
          ? proyectoData.fotosAntes
          : JSON.stringify(proyectoData.fotosAntes)

    const fotosDespues =
      proyectoData.fotosDespues === undefined || proyectoData.fotosDespues === null
        ? null
        : typeof proyectoData.fotosDespues === 'string'
          ? proyectoData.fotosDespues
          : JSON.stringify(proyectoData.fotosDespues)

    const cotizaciones =
      proyectoData.cotizaciones === undefined || proyectoData.cotizaciones === null
        ? null
        : typeof proyectoData.cotizaciones === 'string'
          ? proyectoData.cotizaciones
          : JSON.stringify(proyectoData.cotizaciones)

    // Generar código automático usando tabla de secuencias
    const { generarCorrelativoDB } = await import('@/lib/utils')
    const codigo = await generarCorrelativoDB(db, 'Proyecto', 'PROY', 3)

    const proyecto = await db.proyecto.create({
      data: {
        codigo,
        nombre: proyectoData.nombre,
        categoria: proyectoData.categoria || 'General',
        estado: proyectoData.estado || 'Planificado',
        ubicacion: proyectoData.ubicacion || null,
        fechaInicio: proyectoData.fechaInicio || null,
        fechaFin: proyectoData.fechaFin || null,
        presProg: parseFloat(proyectoData.presProg) || 0,
        presUsado: parseFloat(proyectoData.presUsado) || 0,
        avance: parseInt(proyectoData.avance) || 0,
        descripcion: proyectoData.descripcion || null,
        notas: proyectoData.notas || null,

        // Nuevos campos
        sector: proyectoData.sector || null,
        tipoReparacion: proyectoData.tipoReparacion || null,
        tipoTrabajo: proyectoData.tipoTrabajo || null,
        prioridad: proyectoData.prioridad || null,
        estadoAprobacion: proyectoData.estadoAprobacion || null,
        responsable: proyectoData.responsable || null,
        responsableExterno: proyectoData.responsableExterno || null,
        tiempoEstimado: proyectoData.tiempoEstimado || null,
        monto: parseFloat(proyectoData.monto) || 0,
        fechaInicioReal: proyectoData.fechaInicioReal || null,
        fechaFinReal: proyectoData.fechaFinReal || null,
        comentarios: proyectoData.comentarios || null,
        fotosAntes,
        fotosDespues,
        cotizaciones,

        centroCostoId: proyectoData.centroCostoId || null,
        condominioId: CONDOMINIO_ID,

        // Create related resources
        materiales:
          materiales && materiales.length > 0
            ? {
                create: materiales.map((m: MaterialInput) => ({
                  descripcion: m.descripcion,
                  cantidad: parseFloat(String(m.cantidad)) || 1,
                  unidad: m.unidad || 'unidad',
                  precioUnit: parseFloat(String(m.precioUnit)) || 0,
                  total: parseFloat(String(m.total)) || 0,
                  linkCompra: m.linkCompra || null,
                })),
              }
            : undefined,

        herramientas:
          herramientas && herramientas.length > 0
            ? {
                create: herramientas.map((h: HerramientaInput) => ({
                  nombre: h.nombre,
                  cantidad: parseInt(String(h.cantidad)) || 1,
                })),
              }
            : undefined,

        tareas:
          tareas && tareas.length > 0
            ? {
                create: tareas.map((t: TareaInput) => ({
                  descripcion: t.descripcion,
                  cantidad: parseInt(String(t.cantidad)) || 1,
                  estado: t.estado || 'Pendiente',
                })),
              }
            : undefined,

        personal:
          personal && personal.length > 0
            ? {
                create: personal.map((p: PersonalInput) => ({
                  nombre: p.nombre,
                  tipo: p.tipo || 'Interno',
                  cantidad: parseInt(String(p.cantidad)) || 1,
                  precioUnit: parseFloat(String(p.precioUnit)) || 0,
                  total: parseFloat(String(p.total)) || 0,
                })),
              }
            : undefined,

        documentos:
          documentos && documentos.length > 0
            ? {
                create: documentos.map((d: DocumentoInput) => ({
                  nombre: d.nombre,
                  tipo: d.tipo || 'cotizacion',
                  descripcion: d.descripcion || null,
                  archivo: d.archivo,
                  fechaDoc: d.fechaDoc || null,
                })),
              }
            : undefined,
      },
      include: {
        materiales: true,
        herramientas: true,
        tareas: true,
        personal: true,
        documentos: true,
      },
    })

    // --- Backup a Google Drive (fire-and-forget) ---
    void backupProyectoToDrive(proyecto.id)

    return NextResponse.json(proyecto)
  } catch (error) {
    console.error('Error creating proyecto:', error)
    return handlePrismaError(error)
  }
}

