/**
 * Caché en memoria (por instancia) del resultado de `verifySession`.
 *
 * Motivación: cada request a la API valida la cookie contra la tabla "Session"
 * en Postgres. Con la base en otra región ese viaje cuesta ~130 ms y se paga
 * SIEMPRE, incluso cuando el listado ya está cacheado. Con esta caché, un
 * usuario activo hace como máximo 1 consulta cada 30 s por instancia.
 *
 * Seguridad:
 * - TTL corto (30 s): un logout, cambio de permisos o desactivación de usuario
 *   se refleja casi de inmediato.
 * - `invalidateSession()` se llama en el logout y en cambios de usuario.
 * - Cada instancia de Vercel mantiene su propia caché; el peor caso es el TTL.
 */
export type CachedSession = { userId: string; user: Record<string, any> }

const TTL_MS = 30_000
const MAX_ENTRIES = 500

const store = new Map<string, { value: CachedSession; exp: number }>()

function prune(now: number) {
  if (store.size <= MAX_ENTRIES) return
  for (const [key, entry] of store) {
    if (entry.exp <= now) store.delete(key)
  }
  // Si sigue lleno, elimina los más antiguos (Map conserva el orden de inserción)
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next().value
    if (oldest === undefined) break
    store.delete(oldest)
  }
}

export function getCachedSession(token: string): CachedSession | null {
  const entry = store.get(token)
  if (!entry) return null
  if (entry.exp <= Date.now()) {
    store.delete(token)
    return null
  }
  return entry.value
}

export function setCachedSession(token: string, value: CachedSession): void {
  const now = Date.now()
  store.delete(token)
  store.set(token, { value, exp: now + TTL_MS })
  prune(now)
}

export function invalidateSession(token: string): void {
  if (token) store.delete(token)
}

export function invalidateSessionsForUser(userId: string): void {
  for (const [key, entry] of store) {
    if (entry.value.userId === userId) store.delete(key)
  }
}
