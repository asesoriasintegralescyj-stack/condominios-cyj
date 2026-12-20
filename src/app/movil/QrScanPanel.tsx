'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

type Perfil = {
  id: string
  name: string
  accessCode?: string | null
  permissions?: string[]
}

type ScanLocation = {
  id: string
  name: string
  location: string
  code: string
}

type ScanRecord = {
  id: string
  createdAt: string
  scannedBy?: string
  profileId?: string | null
  latitude?: number | null
  longitude?: number | null
  notes?: string
  location?: ScanLocation | null
  perfil?: { id: string; name: string; accessCode: string } | null
}

type Acceso = {
  id: string
  at: string
  profileId?: string | null
  nombre: string
  codigo: string
}

type Props = {
  perfil: Perfil
  api: (path: string, init?: RequestInit) => Promise<any>
  onSessionExpired?: () => void
}

function fmtHora(iso?: string | null) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('es-CL', {
      timeZone: 'America/Santiago',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  } catch {
    return String(iso)
  }
}

function limpiarNota(notes?: string | null) {
  if (!notes) return ''
  return String(notes).replace(/\s*\[Código:\s*[^\]]+\]/gi, '').trim()
}

function getPosition(timeoutMs = 6000): Promise<{ latitude: number; longitude: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(null)
    let done = false
    const finish = (v: { latitude: number; longitude: number } | null) => {
      if (!done) {
        done = true
        resolve(v)
      }
    }
    const timer = window.setTimeout(() => finish(null), timeoutMs)
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          window.clearTimeout(timer)
          finish({ latitude: pos.coords.latitude, longitude: pos.coords.longitude })
        },
        () => {
          window.clearTimeout(timer)
          finish(null)
        },
        { enableHighAccuracy: true, timeout: Math.max(1000, timeoutMs - 500), maximumAge: 30000 },
      )
    } catch {
      window.clearTimeout(timer)
      finish(null)
    }
  })
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('No se pudo abrir la imagen'))
    }
    img.src = url
  })
}

export default function QrScanPanel({ perfil, api, onSessionExpired }: Props) {
  const [note, setNote] = useState('')
  const noteRef = useRef('')
  useEffect(() => {
    noteRef.current = note
  }, [note])

  // Cámara / escaneo
  const [cameraOn, setCameraOn] = useState(false)
  const [cameraErr, setCameraErr] = useState('')
  const [scanBusy, setScanBusy] = useState(false)
  const [scanErr, setScanErr] = useState('')
  const [lastResult, setLastResult] = useState<ScanRecord | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<number | null>(null)
  const scanningRef = useRef(false)
  const busyRef = useRef(false)
  const lastRawRef = useRef<{ code: string; at: number }>({ code: '', at: 0 })
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const detectorRef = useRef<any>(undefined)
  const fileRef = useRef<HTMLInputElement>(null)

  // Listados
  const [scans, setScans] = useState<ScanRecord[]>([])
  const [loadingScans, setLoadingScans] = useState(true)
  const [mineOnly, setMineOnly] = useState(false)
  const [accesos, setAccesos] = useState<Acceso[]>([])
  const [loadingAccesos, setLoadingAccesos] = useState(true)
  const [miIngreso, setMiIngreso] = useState<Acceso | null>(null)

  const stopCamera = useCallback(() => {
    scanningRef.current = false
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const stream = streamRef.current
    if (stream) {
      stream.getTracks().forEach((t) => {
        try { t.stop() } catch { /* ignore */ }
      })
      streamRef.current = null
    }
    const v = videoRef.current
    if (v) {
      try { v.pause() } catch { /* ignore */ }
      try { (v as any).srcObject = null } catch { /* ignore */ }
    }
    setCameraOn(false)
  }, [])

  const loadScans = useCallback(async () => {
    setLoadingScans(true)
    try {
      const qs = new URLSearchParams({ limit: '30' })
      if (mineOnly) qs.set('mine', '1')
      const data = await api(`/api/movil/qr/scans?${qs.toString()}`)
      setScans(Array.isArray(data.scans) ? data.scans : [])
    } catch (e: any) {
      if (String(e?.message || '').includes('No autenticado')) onSessionExpired?.()
    } finally {
      setLoadingScans(false)
    }
  }, [api, mineOnly, onSessionExpired])

  const loadAccesos = useCallback(async () => {
    setLoadingAccesos(true)
    try {
      const [todos, propios] = await Promise.all([
        api('/api/movil/qr/accesos?limit=15'),
        api('/api/movil/qr/accesos?mine=1&limit=1'),
      ])
      setAccesos(Array.isArray(todos.accesos) ? todos.accesos : [])
      const mio = Array.isArray(propios.accesos) && propios.accesos[0] ? propios.accesos[0] : null
      setMiIngreso(mio)
    } catch {
      /* el historial de ingresos es informativo */
    } finally {
      setLoadingAccesos(false)
    }
  }, [api])

  useEffect(() => {
    loadScans()
  }, [loadScans])

  useEffect(() => {
    loadAccesos()
  }, [loadAccesos])

  useEffect(() => {
    return () => {
      stopCamera()
    }
  }, [stopCamera])

  const getDetector = useCallback(async () => {
    if (detectorRef.current !== undefined) return detectorRef.current
    let det: any = null
    try {
      const BD = (window as any).BarcodeDetector
      if (BD) {
        let supported: string[] | null = null
        try {
          supported = typeof BD.getSupportedFormats === 'function' ? await BD.getSupportedFormats() : null
        } catch { supported = null }
        if (!supported || supported.includes('qr_code')) {
          det = new BD({ formats: ['qr_code'] })
        }
      }
    } catch {
      det = null
    }
    detectorRef.current = det
    return det
  }, [])

  const decodeCanvas = useCallback(async (canvas: HTMLCanvasElement): Promise<string> => {
    try {
      const det = await getDetector()
      if (det) {
        try {
          const codes = await det.detect(canvas)
          if (Array.isArray(codes) && codes.length > 0) {
            const raw = codes.find((c: any) => c?.rawValue)?.rawValue
            if (raw) return String(raw)
          }
        } catch { /* sigue con jsQR */ }
      }
    } catch { /* sigue con jsQR */ }
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return ''
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const mod: any = await import('jsqr')
      const jsQR = mod?.default || mod
      const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })
      return r?.data ? String(r.data) : ''
    } catch {
      return ''
    }
  }, [getDetector])

  const registrarLectura = useCallback(async (raw: string) => {
    const code = String(raw || '').trim()
    if (!code || busyRef.current) return
    const now = Date.now()
    if (lastRawRef.current.code === code && now - lastRawRef.current.at < 8000) return
    lastRawRef.current = { code, at: now }

    busyRef.current = true
    setScanBusy(true)
    setScanErr('')
    stopCamera()
    try {
      const pos = await getPosition()
      const data = await api('/api/movil/qr/scan', {
        method: 'POST',
        body: JSON.stringify({
          code,
          latitude: pos?.latitude,
          longitude: pos?.longitude,
          notes: noteRef.current.trim() || undefined,
        }),
      })
      setLastResult(data.scan || null)
      setNote('')
      try { navigator.vibrate && navigator.vibrate(150) } catch { /* ignore */ }
      await loadScans()
    } catch (e: any) {
      const msg = String(e?.message || 'No se pudo registrar el QR')
      if (msg.includes('No autenticado')) onSessionExpired?.()
      setScanErr(msg)
    } finally {
      busyRef.current = false
      setScanBusy(false)
    }
  }, [api, loadScans, onSessionExpired, stopCamera])

  const scanFrameRef = useRef<() => void>(() => {})
  const scanFrame = useCallback(() => {
    const step = async () => {
      if (!scanningRef.current) return
      const video = videoRef.current
      if (video && video.readyState >= 2 && video.videoWidth > 0 && !busyRef.current) {
        try {
          const canvas = canvasRef.current || document.createElement('canvas')
          canvasRef.current = canvas
          const maxW = 720
          const scale = Math.min(1, maxW / video.videoWidth)
          const w = Math.max(1, Math.round(video.videoWidth * scale))
          const h = Math.max(1, Math.round(video.videoHeight * scale))
          if (canvas.width !== w) canvas.width = w
          if (canvas.height !== h) canvas.height = h
          const ctx = canvas.getContext('2d', { willReadFrequently: true })
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h)
            const raw = await decodeCanvas(canvas)
            if (raw && !busyRef.current) {
              await registrarLectura(raw)
            }
          }
        } catch { /* frame no válido */ }
      }
      if (scanningRef.current && timerRef.current == null) {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null
          scanFrameRef.current()
        }, 220)
      }
    }
    step()
  }, [decodeCanvas, registrarLectura])
  scanFrameRef.current = scanFrame

  const startCamera = useCallback(async () => {
    setCameraErr('')
    setScanErr('')
    setLastResult(null)
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraErr('Este navegador no permite abrir la cámara aquí. Usa "Subir foto del QR".')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      streamRef.current = stream
      scanningRef.current = true
      setCameraOn(true)
    } catch (e: any) {
      const name = String(e?.name || '')
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setCameraErr('Permiso de cámara denegado. Habilítalo en el navegador o sube una foto del QR.')
      } else if (name === 'NotFoundError') {
        setCameraErr('No se encontró una cámara en este dispositivo. Usa "Subir foto del QR".')
      } else {
        setCameraErr('No se pudo abrir la cámara. Usa "Subir foto del QR".')
      }
      setCameraOn(false)
    }
  }, [])

  useEffect(() => {
    if (!cameraOn) return
    let cancelled = false
    const v = videoRef.current
    const stream = streamRef.current
    if (v && stream) {
      try { v.srcObject = stream } catch { /* ignore */ }
      v.play()
        .then(() => {
          if (cancelled) return
          if (timerRef.current == null) scanFrameRef.current()
        })
        .catch(() => {
          if (!cancelled) setCameraErr('No se pudo iniciar la vista de cámara. Intenta nuevamente.')
        })
    }
    return () => { cancelled = true }
  }, [cameraOn])

  const onPickImage = async (file: File | null) => {
    if (!file) return
    setScanErr('')
    setCameraErr('')
    setLastResult(null)
    stopCamera()
    try {
      const img = await loadImageFromFile(file)
      const canvas = document.createElement('canvas')
      let raw = ''
      for (const maxW of [1000, 1600, 700]) {
        const scale = Math.min(1, maxW / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) continue
        ctx.drawImage(img, 0, 0, w, h)
        raw = await decodeCanvas(canvas)
        if (raw) break
      }
      if (!raw) {
        setScanErr('No se pudo leer ningún QR en la imagen. Intenta con una foto más nítida del código.')
        return
      }
      await registrarLectura(raw)
    } catch (e: any) {
      setScanErr(e?.message || 'No se pudo procesar la imagen')
    }
  }

  const miCodigo = perfil.accessCode || ''

  return (
    <div className="space-y-3">
      {/* Identidad de la sesión */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-slate-500">Ingresaste como</div>
            <div className="font-semibold text-slate-900 leading-snug">{perfil.name}</div>
          </div>
          <span className="shrink-0 px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-100 text-teal-800 text-sm font-mono font-bold">
            {miCodigo || '—'}
          </span>
        </div>
        <div className="mt-2 text-xs text-slate-500">
          {miIngreso
            ? <>Último ingreso a la plataforma: <span className="font-medium text-slate-700">{fmtHora(miIngreso.at)}</span></>
            : <>Los QR que registres quedarán a tu nombre y código.</>}
        </div>
      </div>

      {/* Escáner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div>
          <div className="font-semibold text-slate-800">Escanear QR de ronda</div>
          <div className="text-xs text-slate-500 mt-0.5">
            Apunta la cámara al QR del punto de control o sube una foto del código.
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Nota (opcional para la próxima lectura)</label>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ej: novedad en el punto, todo en orden..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>

        {cameraOn ? (
          <div className="space-y-2">
            <div className="relative rounded-xl overflow-hidden bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full h-64 object-cover"
              />
              <div className="pointer-events-none absolute inset-6 border-2 border-white/80 rounded-xl" />
            </div>
            <button
              onClick={stopCamera}
              className="w-full py-3 rounded-xl border border-slate-300 text-slate-700 font-medium"
            >
              Detener cámara
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2">
            <button
              onClick={startCamera}
              disabled={scanBusy}
              className="w-full py-3.5 rounded-xl bg-teal-700 text-white font-semibold disabled:opacity-50 active:scale-[0.99]"
            >
              {scanBusy ? 'Registrando QR...' : '📷 Abrir cámara y escanear'}
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              disabled={scanBusy}
              className="w-full py-3 rounded-xl border border-slate-300 text-slate-700 font-medium disabled:opacity-50"
            >
              🖼️ Subir foto del QR
            </button>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0] || null
            e.target.value = ''
            onPickImage(f)
          }}
        />

        {scanBusy && (
          <div className="text-sm text-teal-700 bg-teal-50 border border-teal-100 rounded-xl px-3 py-2 text-center">
            Registrando lectura y obteniendo ubicación...
          </div>
        )}
        {cameraErr && (
          <div className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">{cameraErr}</div>
        )}
        {scanErr && (
          <div className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2">{scanErr}</div>
        )}

        {lastResult && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-1">
            <div className="flex items-center gap-2 text-emerald-800 font-semibold">
              <span className="inline-flex w-6 h-6 rounded-full bg-emerald-600 text-white items-center justify-center text-sm">✓</span>
              QR registrado
            </div>
            <div className="text-base font-bold text-slate-900">{lastResult.location?.name || 'Punto registrado'}</div>
            {lastResult.location?.location && (
              <div className="text-xs text-slate-600">{lastResult.location.location}</div>
            )}
            <div className="text-sm text-slate-700 pt-1">
              Registrado por: <span className="font-semibold">{lastResult.perfil?.name || lastResult.scannedBy || perfil.name}</span>
              {(lastResult.perfil?.accessCode || miCodigo) && (
                <> · Código <span className="font-mono font-bold">{lastResult.perfil?.accessCode || miCodigo}</span></>
              )}
            </div>
            <div className="text-xs text-slate-500">{fmtHora(lastResult.createdAt)}</div>
            {lastResult.latitude != null && lastResult.longitude != null && (
              <div className="text-[11px] text-slate-400">
                GPS: {lastResult.latitude.toFixed(5)}, {lastResult.longitude.toFixed(5)}
              </div>
            )}
            <button
              onClick={() => { setLastResult(null); setScanErr(''); }}
              className="mt-2 w-full py-2.5 rounded-xl bg-emerald-700 text-white text-sm font-semibold"
            >
              Escanear otro QR
            </button>
          </div>
        )}
      </div>

      {/* Últimos registros QR */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-slate-800">Últimos QR registrados</div>
            <div className="text-[11px] text-slate-500">Persona y código que registró cada lectura</div>
          </div>
          <button onClick={loadScans} disabled={loadingScans} className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium disabled:opacity-50">
            Actualizar
          </button>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setMineOnly(false)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium ${!mineOnly ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-600'}`}
          >
            Todos
          </button>
          <button
            onClick={() => setMineOnly(true)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium ${mineOnly ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-600'}`}
          >
            Mis registros
          </button>
        </div>

        {loadingScans ? (
          <div className="text-sm text-slate-400 text-center py-4">Cargando registros...</div>
        ) : scans.length === 0 ? (
          <div className="text-sm text-slate-400 text-center py-4 border border-dashed border-slate-200 rounded-xl">
            Aún no hay QR registrados.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {scans.map((s) => (
              <div key={s.id} className="py-2.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 leading-snug">{s.location?.name || 'QR registrado'}</div>
                  {s.location?.location && (
                    <div className="text-[11px] text-slate-500">{s.location.location}</div>
                  )}
                  <div className="text-xs text-slate-600 mt-1">
                    👤 {s.perfil?.name || s.scannedBy || '—'}
                    {(s.perfil?.accessCode) && (
                      <> · Código <span className="font-mono font-semibold">{s.perfil.accessCode}</span></>
                    )}
                  </div>
                  {limpiarNota(s.notes) && (
                    <div className="text-[11px] text-slate-500 mt-0.5">{limpiarNota(s.notes)}</div>
                  )}
                </div>
                <div className="shrink-0 text-[11px] text-slate-500 font-mono text-right">{fmtHora(s.createdAt)}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Ingresos a la plataforma */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-slate-800">Ingresos a la plataforma</div>
            <div className="text-[11px] text-slate-500">Quién ingresó con su código</div>
          </div>
          <button onClick={loadAccesos} disabled={loadingAccesos} className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium disabled:opacity-50">
            Actualizar
          </button>
        </div>
        {loadingAccesos ? (
          <div className="text-sm text-slate-400 text-center py-3">Cargando ingresos...</div>
        ) : accesos.length === 0 ? (
          <div className="text-sm text-slate-400 text-center py-3">Sin registros de ingreso.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {accesos.map((a) => (
              <div key={a.id} className="py-2 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm text-slate-800 truncate">{a.nombre}</div>
                  <div className="text-[11px] text-slate-500">
                    Código <span className="font-mono font-semibold text-slate-700">{a.codigo || '—'}</span>
                  </div>
                </div>
                <div className="shrink-0 text-[11px] text-slate-500 font-mono">{fmtHora(a.at)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
