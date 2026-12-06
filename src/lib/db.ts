import { PrismaClient } from '@prisma/client'
import { Pool as PgPool } from 'pg'

// Force reload after database reset - v2
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

// Singleton correcto: reutilizar la instancia en desarrollo para evitar
// quedarse sin conexiones durante hot-reload de Next.js.
//
// OPTIMIZADO: Migrado de Aiven a Neon (pooler/transaction-mode via pgbouncer).
// El host "-pooler" de Neon multiplexa clientes sobre un pool pequeño de
// conexiones reales, por lo que un connection_limit mayor ya NO satura la BD.
// connection_limit=1 serializaba TODAS las queries del proceso (y las
// rutas API hacían 15+ round-trips de esquema en cada request => 3-10s).
// Ahora: connection_limit=5 (en Vercel, por instancia; tráfico real es bajo)
const databaseUrl = process.env.DATABASE_URL || ''
const connectionLimit = 5
const poolTimeout = 15
// OJO: Neon usa pooler (pgbouncer en transaction mode). Prisma necesita el flag
// `pgbouncer=true` para deshabilitar prepared statements (fallan/reintentan en
// transaction pooling y añaden segundos por request).
const usesPgbouncer = /-pooler\./.test(databaseUrl)

const connectionString = databaseUrl.includes('?')
  ? databaseUrl + (
      databaseUrl.includes('connection_limit')
        ? ''
        : `&connection_limit=${connectionLimit}&pool_timeout=${poolTimeout}${usesPgbouncer ? '&pgbouncer=true' : ''}`
    )
  : databaseUrl + `?connection_limit=${connectionLimit}&pool_timeout=${poolTimeout}${usesPgbouncer ? '&pgbouncer=true' : ''}`

export const db = globalForPrisma.prisma ?? new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  datasources: {
    db: {
      url: connectionString,
    },
  },
})

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db

// ─────────────────────────────────────────────────────────────────────────────
// Pool pg DIRECTO (protocolo simple, sin prepared statements):
// El motor de Prisma (Rust) mostró latencias de 2-9 s en queries con
// json_build_object/subconsultas vía pgbouncer (Neon transaction mode), mientras
// node-postgres sobre la misma conexión gratuita entrega ~150 ms. Esta sección
// ofrece un escape directo para esas queries pesadas.
// ─────────────────────────────────────────────────────────────────────────────

type GlobalPg = typeof globalThis & { __cyjPgPool?: InstanceType<typeof PgPool> }
const globalPg = globalThis as GlobalPg
export const pgPool: InstanceType<typeof PgPool> =
  globalPg.__cyjPgPool ??
  new PgPool({
    connectionString: databaseUrl,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    // pooler de Neon (-pooler): TLS requerido; chain of trust simplificada por proxy
    ssl: /-pooler\.|\bneon\.tech\b/.test(databaseUrl) ? { rejectUnauthorized: false } : undefined,
  })
if (process.env.NODE_ENV !== 'production') globalPg.__cyjPgPool = pgPool

/** Query directa con node-postgres (protocolo simple). Devuelve rows. */
export async function pgQuery<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const res = await pgPool.query(sql, params as any[])
  return res.rows as T[]
}

/**
 * Ejecuta una función Prisma con reintentos automáticos.
 *
 * En Aiven, las conexiones pueden fallar intermitentemente por:
 *  - Pool de conexiones agotado
 *  - Timeouts de red entre Vercel y Aiven
 *  - Reinicios del servicio gratuito
 *  - "Too many database connections opened"
 *
 * Esta función reintenta hasta 5 veces con backoff exponencial.
 * Para errores de saturación de conexiones, agrega un delay extra
 * de 2s antes del backoff normal para dar tiempo a que otras
 * serverless functions liberen sus conexiones.
 *
 * Uso:
 *   const personal = await withRetry(() => db.personal.findMany())
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = 5,
  baseDelayMs: number = 800
): Promise<T> {
  let lastError: unknown

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn()
    } catch (error: unknown) {
      lastError = error

      const err = error as { code?: string; message?: string }

      // Errores de Prisma reintentables
      const isPrismaRetryable =
        err?.code === 'P1001' || // Connection refused
        err?.code === 'P1002' || // Connection terminated
        err?.code === 'P1017' || // Server closed the connection
        err?.code === 'P2024' || // Timed out fetching connection from pool
        err?.code === 'P5010'    // Connection timeout

      // Errores de PostgreSQL reintentables
      const isPgRetryable =
        err?.message && (
          err.message.includes('Connection refused') ||
          err.message.includes('Connection terminated') ||
          err.message.includes('Timed out') ||
          err.message.includes('timeout') ||
          err.message.includes('ECONNRESET') ||
          err.message.includes('ETIMEDOUT') ||
          err.message.includes("Can't reach database server") ||
          err.message.includes('Too many database connections') ||
          err.message.includes('remaining connection slots') ||
          err.message.includes('too many clients already') ||
          err.message.includes('connection slot') ||
          err.message.includes('no more connections') ||
          err.message.includes('could not establish a connection')
        )

      const isRetryable = isPrismaRetryable || isPgRetryable

      if (!isRetryable || attempt === maxRetries) {
        throw error
      }

      // Si es error de saturación de conexiones, agregar delay extra
      // para dar chance a que otras funciones liberen sus pools
      const isSaturation = err?.message?.includes('Too many database connections') ||
        err?.message?.includes('remaining connection slots') ||
        err?.message?.includes('too many clients already')

      if (isSaturation) {
        await new Promise(resolve => setTimeout(resolve, 2000))
      }

      // Backoff exponencial: 800ms, 1600ms, 3200ms, 6400ms, 12800ms
      const delay = baseDelayMs * Math.pow(2, attempt - 1)
      console.warn(
        `[withRetry] Intento ${attempt}/${maxRetries} falló (${err?.code || 'unknown'}), ` +
        `reintentando en ${delay}ms...`
      )
      await new Promise(resolve => setTimeout(resolve, delay))
    }
  }

  throw lastError
}
