'use client'

import { useEffect, useState } from 'react'

async function limpiarCacheYServiceWorker() {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations()
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)))
    }
  } catch { /* sin soporte o bloqueado */ }
  try {
    if ('caches' in window) {
      const keys = await caches.keys()
      await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)))
    }
  } catch { /* sin soporte o bloqueado */ }
}

export default function MovilError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const [reparando, setReparando] = useState(false)

  useEffect(() => {
    console.error('[MovilErrorBoundary]', error)
  }, [error])

  const reparar = async () => {
    setReparando(true)
    await limpiarCacheYServiceWorker()
    try { window.location.reload() } catch { setReparando(false) }
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-teal-700 to-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-6 text-center space-y-4">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center text-2xl font-bold">!</div>
        <div>
          <h1 className="text-lg font-bold text-slate-900">Algo salió mal al cargar la app</h1>
          <p className="text-sm text-slate-500 mt-1">
            No pudimos mostrar la app móvil. Revisa tu conexión e inténtalo de nuevo; si sigue igual, repara la app para limpiar la copia guardada en tu teléfono.
          </p>
        </div>
        <div className="space-y-2">
          <button
            onClick={() => reset()}
            className="w-full rounded-xl bg-teal-700 text-white font-semibold py-3 disabled:opacity-50"
            disabled={reparando}
          >
            Reintentar
          </button>
          <button
            onClick={reparar}
            disabled={reparando}
            className="w-full rounded-xl border border-slate-300 text-slate-700 font-medium py-3 disabled:opacity-50"
          >
            {reparando ? 'Reparando...' : 'Reparar y recargar'}
          </button>
        </div>
        {error?.message && (
          <p className="text-[11px] text-slate-400 break-words">Detalle: {error.message}</p>
        )}
      </div>
    </div>
  )
}
