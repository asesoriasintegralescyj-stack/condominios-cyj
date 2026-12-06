import { db } from './db'

/**
 * Caché de "schema guards": ejecuta una verificación/migración de esquema
 * UNA SOLA VEZ por proceso y reutiliza el resultado en todos los requests
 * siguientes.
 *
 * Motivación: varias rutas API ejecutaban ensureColumns() en CADA request,
 * lo que agregaba 10-15 round-trips a information_schema/pg_indexes antes
 * de la query real (~2-3 s con latencia Neon en la región us-east-2).
 *
 * - Si fn() falla (ej. red), se limpia la caché para reintentar en el próximo request.
 * - Los errores internos de los guards están auto-contenidos (try/catch por columna).
 */
const cache = new Map<string, Promise<unknown>>()

export function runOnce<T>(key: string, fn: () => Promise<T>): Promise<T> {
  let p = cache.get(key) as Promise<T> | undefined
  if (!p) {
    p = Promise.resolve()
      .then(fn)
      .catch((e) => {
        cache.delete(key)
        throw e
      })
    cache.set(key, p)
  }
  return p
}

/**
 * Verifica en una sola query (1 round-trip) si falta alguna columna/índice/FK,
 * reemplazando N queries separadas a information_schema.
 */
export async function columnsExist(table: string, columns: string[]): Promise<Record<string, boolean>> {
  const rows = await db.$queryRawUnsafe<{ column_name: string }[]>(
    `SELECT column_name FROM information_schema.columns WHERE table_name = $1`,
    table
  )
  const present = new Set(rows.map((r) => r.column_name))
  const out: Record<string, boolean> = {}
  for (const c of columns) out[c] = present.has(c)
  return out
}
