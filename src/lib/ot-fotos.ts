import { createHash } from 'node:crypto'

/**
 * Manejo de fotos de Órdenes de Trabajo.
 *
 * Las fotos se guardan como un JSON de data URLs base64 dentro de columnas TEXT.
 * El límite de payload de Vercel (~4,5 MB) obliga a:
 *  - No reenviar las fotos ya guardadas en cada edición: el frontend las envía
 *    como referencias "@ref:<sha1>" y aquí se resuelven contra las guardadas.
 *  - Limitar el tamaño de cada foto nueva y la cantidad de fotos nuevas.
 *  - Evitar devolver las fotos completas en la respuesta del guardado.
 */

export const MAX_FOTOS_NUEVAS = 12
export const MAX_FOTOS_TOTAL = 60 // permite conservar OTs antiguas con más de 12 fotos
export const MAX_FOTO_CHARS = 1_900_000 // ~1,4 MB reales por foto (data URL base64)
export const MAX_DIM_FOTO_WEB = 1280

export function parseFotosJson(valor: string | null | undefined): string[] {
  if (!valor) return []
  try {
    const parsed = JSON.parse(valor)
    if (Array.isArray(parsed)) return parsed.filter((x: unknown): x is string => typeof x === 'string')
    if (parsed && typeof parsed === 'object') {
      return Object.values(parsed).filter((x: unknown): x is string => typeof x === 'string')
    }
    return []
  } catch {
    // JSON malformado: intentar extraer data URLs
    const matches = valor.match(/"?(data:image\/[^"]+)"?/g)
    return matches ? matches.map((m) => m.replace(/^"|"$/g, '')) : []
  }
}

export function contarFotosJson(valor: string | null | undefined): number {
  return parseFotosJson(valor).length
}

export type ResultadoFotos = { fotos: string[] } | null | undefined | { error: string }

/**
 * Resuelve el array de fotos que envía el frontend al editar una OT:
 * - null            → borrar todas las fotos
 * - [] o undefined  → no tocar las fotos existentes
 * - "@ref:<sha1>"   → reemplaza por la foto ya guardada cuyo sha1 coincide
 * - data URL        → foto nueva (se valida tamaño y cantidad)
 */
export function resolverFotosEdicion(
  valor: unknown,
  actualesStr: string | null | undefined
): ResultadoFotos {
  if (valor === null) return null
  if (!Array.isArray(valor) || valor.length === 0) return undefined
  if (valor.length > MAX_FOTOS_TOTAL) {
    return { error: `Máximo ${MAX_FOTOS_TOTAL} fotos por lado.` }
  }

  const actuales = parseFotosJson(actualesStr)
  const porHash = new Map<string, string>()
  for (const url of actuales) {
    porHash.set(createHash('sha1').update(url).digest('hex'), url)
  }

  const fotos: string[] = []
  let nuevas = 0
  for (const item of valor) {
    if (typeof item !== 'string' || !item) continue
    if (item.startsWith('@ref:')) {
      const real = porHash.get(item.slice(5))
      if (real) fotos.push(real)
      continue
    }
    if (item.length > MAX_FOTO_CHARS) {
      return { error: 'Una foto es demasiado grande (máx ~1,4 MB). Vuelve a agregarla para comprimirla.' }
    }
    fotos.push(item)
    nuevas++
  }
  if (fotos.length === 0) return undefined // solo referencias inválidas: no tocar
  if (nuevas > MAX_FOTOS_NUEVAS) {
    return { error: `Máximo ${MAX_FOTOS_NUEVAS} fotos nuevas por lado en cada guardado.` }
  }
  return { fotos }
}

/**
 * Valida fotos en la creación de una OT nueva (todas son fotos nuevas).
 */
export function validarFotosNuevas(valor: unknown): { fotos: string[] | null } | { error: string } {
  if (valor === null || valor === undefined) return { fotos: null }
  if (!Array.isArray(valor) || valor.length === 0) return { fotos: null }
  if (valor.length > MAX_FOTOS_NUEVAS) {
    return { error: `Máximo ${MAX_FOTOS_NUEVAS} fotos por lado.` }
  }
  const fotos: string[] = []
  for (const item of valor) {
    if (typeof item !== 'string' || !item) continue
    if (item.length > MAX_FOTO_CHARS) {
      return { error: 'Una foto es demasiado grande (máx ~1,4 MB). Vuelve a agregarla para comprimirla.' }
    }
    fotos.push(item)
  }
  return { fotos: fotos.length > 0 ? fotos : null }
}
