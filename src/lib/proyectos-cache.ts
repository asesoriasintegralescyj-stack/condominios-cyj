/**
 * Caché en memoria (por proceso) del listado de Proyectos.
 *
 * Motivación: el listado /api/proyectos es la ruta más costosa. La latencia
 * residual de Neon (lectura de páginas frías desde su object storage) provoca
 * saltos de 0.9s a 4s en la misma query. Con una caché de 60s por término de
 * búsqueda, la carga del módulo pasa a ser casi instantánea tras la primera.
 *
 * - TTL 60s: acota la obsolescencia (multi-instancia en Vercel = cachés
 *   independientes; el usuario real es 1 admin, impacto mínimo).
 * - Las mutaciones de Proyecto (y las rutas que actualizan sus vinculaciones)
 *   llaman a clearProyectosListCache() para invalidar de inmediato.
 */

type Entry = { t: number; data: unknown[] }

const cache = new Map<string, Entry>()
const TTL_MS = 60_000

export function getProyectosListCache(key: string): unknown[] | null {
  const e = cache.get(key)
  if (!e) return null
  if (Date.now() - e.t > TTL_MS) {
    cache.delete(key)
    return null
  }
  return e.data
}

export function setProyectosListCache(key: string, data: unknown[]): void {
  cache.set(key, { t: Date.now(), data })
}

export function clearProyectosListCache(): void {
  cache.clear()
}
