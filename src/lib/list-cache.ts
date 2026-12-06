/**
 * Caché corta (10 s) de los listados de OT y SC.
 *
 * Con la base en otra región, cada listado cuesta 1 round-trip (~130 ms).
 * Un TTL de 10 s elimina ese viaje en la navegación normal (entrar y salir de
 * los módulos) sin que los cambios tarden en verse: cualquier escritura llama
 * a `clearListCache()`.
 *
 * - Por instancia y por proceso: en Vercel cada instancia tiene su copia.
 * - TTL 10 s acota cualquier invalidación que falte por un camino nuevo.
 */
const TTL_MS = 10_000
const MAX_ENTRIES = 200

const store = new Map<string, { value: unknown; exp: number }>()

function prune(now: number) {
  for (const [key, entry] of store) {
    if (entry.exp <= now) store.delete(key)
  }
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next().value
    if (oldest === undefined) break
    store.delete(oldest)
  }
}

export function getListCache<T>(key: string): T | null {
  const entry = store.get(key)
  if (!entry) return null
  if (entry.exp <= Date.now()) {
    store.delete(key)
    return null
  }
  return entry.value as T
}

export function setListCache<T>(key: string, value: T): void {
  const now = Date.now()
  store.delete(key)
  store.set(key, { value, exp: now + TTL_MS })
  prune(now)
}

/** Invalida todos los listados (se llama tras cualquier escritura de OT/SC). */
export function clearListCache(): void {
  store.clear()
}
