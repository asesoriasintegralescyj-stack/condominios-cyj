// Utilidades para los códigos QR de puntos de ronda de Laguna Norte.
// Formato del QR: LNRONDA|P<numero>|<hash FNV-1a en base36>
// Generado por la app Ronda Laguna (ronda-laguna-norte) y usado también aquí
// para que la PWA móvil pueda escanear los mismos códigos impresos.

export function rondaQrCod(pointId: string): string {
  let h = 2166136261
  for (const ch of 'LagunaNorte·Ronda·2026·' + pointId) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h.toString(36).toUpperCase().padStart(7, '0').slice(-7)
}

export function buildRondaQr(pointId: string): string {
  return `LNRONDA|${pointId}|${rondaQrCod(pointId)}`
}

export type RondaQrParsed = {
  pointId: string
  pointNumber: number
  hash: string
  valid: boolean
}

export function parseRondaQr(raw: string): RondaQrParsed | null {
  const s = String(raw || '').trim()
  const m = s.match(/^LNRONDA\|(P\d+)\|([A-Z0-9]+)$/i)
  if (!m) return null
  const pointId = m[1].toUpperCase()
  const hash = m[2].toUpperCase()
  const pointNumber = parseInt(pointId.slice(1), 10)
  if (!Number.isFinite(pointNumber) || pointNumber <= 0) return null
  return { pointId, pointNumber, hash, valid: hash === rondaQrCod(pointId) }
}
