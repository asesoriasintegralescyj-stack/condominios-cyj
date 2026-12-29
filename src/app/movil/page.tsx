'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import QrScanPanel from './QrScanPanel'

type Perfil = {
  id: string
  name: string
  accessCode?: string | null
  color?: string | null
  permissions?: string[]
  personalId?: string | null
}
type OT = {
  id: string
  otNum: string
  titulo: string
  tipo?: string | null
  prioridad?: string | null
  estado: string
  ubicacion?: string | null
  descripcion?: string | null
  notas?: string | null
  progreso?: number | null
  fechaInicioReal?: string | null
  fechaFinReal?: string | null
  fotosAntesCount?: number
  fotosDespuesCount?: number
  fotosAntes?: string[]
  fotosDespues?: string[]
  asignado?: { id: string; nombre: string } | null
  propiedad?: { id: string; nombre: string } | null
  tareas?: { id: string; descripcion: string; estado: string; ok: boolean; noOk: boolean; na: boolean }[]
  updatedAt?: string
}

const TOKEN_KEY = 'movil_ot_token'
const PERFIL_KEY = 'movil_ot_perfil'

// Almacenamiento seguro: algunos navegadores/webviews móviles bloquean localStorage
// (modo privado, cookies/datos bloqueados, cuota llena) y lanzan SecurityError.
// En ese caso la sesión vive solo en memoria mientras la pestaña esté abierta.
const memStore = new Map<string, string>()
function storageGet(key: string): string | null {
  if (memStore.has(key)) return memStore.get(key) ?? null
  if (typeof window === 'undefined') return null
  try { return window.localStorage.getItem(key) } catch { return null }
}
function storageSet(key: string, value: string) {
  memStore.set(key, value)
  try { window.localStorage.setItem(key, value) } catch { /* almacenamiento bloqueado: seguimos en memoria */ }
}
function storageRemove(key: string) {
  memStore.delete(key)
  try { window.localStorage.removeItem(key) } catch { /* almacenamiento bloqueado */ }
}

function getToken() {
  return storageGet(TOKEN_KEY) || ''
}
function setSession(token: string, perfil: Perfil) {
  storageSet(TOKEN_KEY, token)
  storageSet(PERFIL_KEY, JSON.stringify(perfil))
}
function clearSession() {
  storageRemove(TOKEN_KEY)
  storageRemove(PERFIL_KEY)
}
function getSavedPerfil(): Perfil | null {
  try { return JSON.parse(storageGet(PERFIL_KEY) || 'null') } catch { return null }
}

async function api(path: string, init: RequestInit = {}) {
  const token = getToken()
  const headers: Record<string, string> = { ...(init.headers as any || {}) }
  if (token) headers['Authorization'] = `Bearer ${token}`
  if (!(init.body instanceof FormData) && !headers['Content-Type']) headers['Content-Type'] = 'application/json'
  const res = await fetch(path, { ...init, headers, cache: 'no-store' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || `Error ${res.status}`)
  return data
}

async function fileToDataUrl(file: File, maxDim = 1280, quality = 0.72): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('No se pudo leer la foto'))
    reader.readAsDataURL(file)
  })
  // resize via canvas
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = () => reject(new Error('No se pudo procesar la imagen'))
    i.src = dataUrl
  })
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
  const w = Math.max(1, Math.round(img.width * scale))
  const h = Math.max(1, Math.round(img.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return dataUrl
  ctx.drawImage(img, 0, 0, w, h)
  return canvas.toDataURL('image/jpeg', quality)
}

const MAX_FOTOS_LADO = 12

// Convierte las fotos elegidas (cámara o galería). Si una imagen no se puede procesar,
// se omite en vez de botar toda la selección.
async function filesToDataUrls(files: FileList | null, max: number): Promise<{ urls: string[]; failed: number }> {
  if (!files || files.length === 0 || max <= 0) return { urls: [], failed: 0 }
  const list = Array.from(files).slice(0, max)
  const urls: string[] = []
  let failed = 0
  for (const f of list) {
    try { urls.push(await fileToDataUrl(f)) } catch { failed++ }
  }
  return { urls, failed }
}

function estadoColor(estado: string) {
  switch (estado) {
    case 'Completado': return 'bg-emerald-100 text-emerald-800 border-emerald-200'
    case 'En Progreso': return 'bg-amber-100 text-amber-800 border-amber-200'
    case 'Cancelado': return 'bg-slate-100 text-slate-600 border-slate-200'
    default: return 'bg-sky-100 text-sky-800 border-sky-200'
  }
}
function prioridadColor(p?: string | null) {
  switch (p) {
    case 'Urgente': return 'text-red-600'
    case 'Alta': return 'text-orange-600'
    case 'Baja': return 'text-slate-500'
    default: return 'text-amber-600'
  }
}

export default function MovilOTPage() {
  const [perfil, setPerfil] = useState<Perfil | null>(null)
  const [booting, setBooting] = useState(true)

  // login
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false)
  const [loginError, setLoginError] = useState('')
  const [loginLoading, setLoginLoading] = useState(false)

  // list
  const [ots, setOts] = useState<OT[]>([])
  const [loadingOts, setLoadingOts] = useState(false)
  const [filtroEstado, setFiltroEstado] = useState('all')
  const [busqueda, setBusqueda] = useState('')
  const [modo, setModo] = useState<'ot' | 'qr'>('ot')
  const [ingreso, setIngreso] = useState<{ at: string; nombre: string; codigo: string } | null>(null)

  // detail
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<OT | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState('')
  const [saveErr, setSaveErr] = useState('')

  // local editable copies
  const [fotosAntes, setFotosAntes] = useState<string[]>([])
  const [fotosDespues, setFotosDespues] = useState<string[]>([])
  const [estado, setEstado] = useState('Pendiente')
  const [notas, setNotas] = useState('')
  const [progreso, setProgreso] = useState(0)

  const beforeInputRef = useRef<HTMLInputElement>(null)
  const afterInputRef = useRef<HTMLInputElement>(null)

  // create OT
  const [creating, setCreating] = useState(false)
  const [newTitulo, setNewTitulo] = useState('')
  const [newTipo, setNewTipo] = useState('Correctivo')
  const [newPrioridad, setNewPrioridad] = useState('Media')
  const [newUbicacion, setNewUbicacion] = useState('')
  const [newPropiedadId, setNewPropiedadId] = useState('')
  const [newCentroCostoId, setNewCentroCostoId] = useState('')
  const [newDescripcion, setNewDescripcion] = useState('')
  const [newNotas, setNewNotas] = useState('')
  const [newTareas, setNewTareas] = useState('')
  const [newFotosAntes, setNewFotosAntes] = useState<string[]>([])
  const [newFotosDespues, setNewFotosDespues] = useState<string[]>([])
  const [createIdem, setCreateIdem] = useState('')
  const [createErr, setCreateErr] = useState('')
  const [creatingSave, setCreatingSave] = useState(false)
  const [propiedades, setPropiedades] = useState<{ id: string; nombre: string }[]>([])
  const [centrosCosto, setCentrosCosto] = useState<{ id: string; codigo: string; nombre: string }[]>([])
  const newBeforeRef = useRef<HTMLInputElement>(null)
  const newAfterRef = useRef<HTMLInputElement>(null)

  const loadOts = useCallback(async () => {
    setLoadingOts(true)
    try {
      const qs = new URLSearchParams()
      if (filtroEstado !== 'all') qs.set('estado', filtroEstado)
      if (busqueda.trim()) qs.set('search', busqueda.trim())
      const data = await api(`/api/movil/ots?${qs.toString()}`)
      setOts(data.ots || [])
    } catch (e: any) {
      if (String(e.message).includes('No autenticado')) {
        clearSession(); setPerfil(null)
      }
    } finally {
      setLoadingOts(false)
    }
  }, [filtroEstado, busqueda])

  useEffect(() => {
    const token = getToken()
    const p = getSavedPerfil()
    if (!token || !p) {
      setBooting(false)
      return
    }
    setPerfil(p)
    let cancelled = false
    const ctrl = new AbortController()
    // Si /me tarda demasiado (red móvil lenta), no dejar la app en "Cargando..." para siempre
    const timer = window.setTimeout(() => ctrl.abort(), 8000)
    api('/api/movil/me', { signal: ctrl.signal })
      .then(d => {
        if (cancelled) return
        setPerfil(d.perfil)
        storageSet(PERFIL_KEY, JSON.stringify(d.perfil))
      })
      .catch((e: any) => {
        if (cancelled) return
        // Solo cerrar sesión si el servidor la rechazó (401). Timeout/red: seguir con sesión local.
        if (String(e?.message || '').includes('No autenticado')) {
          clearSession(); setPerfil(null)
        }
      })
      .finally(() => {
        window.clearTimeout(timer)
        if (!cancelled) setBooting(false)
      })
    return () => { cancelled = true; window.clearTimeout(timer); ctrl.abort() }
  }, [])

  useEffect(() => {
    if (perfil) loadOts()
  }, [perfil, loadOts])

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
    let reloaded = false
    const hadController = !!navigator.serviceWorker.controller
    const onControllerChange = () => {
      // Cuando una versión nueva del SW toma control, recargar una vez para usar el build nuevo
      if (!hadController || reloaded) return
      reloaded = true
      window.location.reload()
    }
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
    navigator.serviceWorker
      .register('/sw-movil.js', { scope: '/movil', updateViaCache: 'none' })
      .then(reg => { reg.update().catch(() => {}) })
      .catch(() => {})
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
  }, [])

  const openOt = async (id: string) => {
    setSelectedId(id)
    setLoadingDetail(true)
    setSaveMsg(''); setSaveErr('')
    try {
      const data = await api(`/api/movil/ots/${id}?fotos=true`)
      setDetail(data)
      setFotosAntes(Array.isArray(data.fotosAntes) ? data.fotosAntes : [])
      setFotosDespues(Array.isArray(data.fotosDespues) ? data.fotosDespues : [])
      setEstado(data.estado || 'Pendiente')
      setNotas(data.notas || '')
      setProgreso(Number(data.progreso || 0))
    } catch (e: any) {
      setSaveErr(e.message || 'Error al cargar OT')
    } finally {
      setLoadingDetail(false)
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoginError('')
    setLoginLoading(true)
    try {
      const data = await api('/api/movil/login', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim(), password: password || undefined }),
      })
      setSession(data.token, data.perfil)
      setPerfil(data.perfil)
      setIngreso(data.ingreso || null)
      setCode(''); setPassword(''); setNeedsPassword(false)
    } catch (err: any) {
      const msg = err.message || 'No se pudo ingresar'
      setLoginError(msg)
      if (msg.toLowerCase().includes('contraseña')) setNeedsPassword(true)
    } finally {
      setLoginLoading(false)
    }
  }

  const logout = () => {
    clearSession(); setPerfil(null); setOts([]); setDetail(null); setSelectedId(null); setModo('ot'); setIngreso(null)
  }

  const addPhotos = async (files: FileList | null, which: 'antes' | 'despues') => {
    if (!files || files.length === 0) return
    setSaveErr('')
    const actuales = which === 'antes' ? fotosAntes.length : fotosDespues.length
    const room = MAX_FOTOS_LADO - actuales
    if (room <= 0) {
      setSaveErr(`Máximo ${MAX_FOTOS_LADO} fotos por lado. Elimina alguna para agregar otra.`)
      return
    }
    const { urls, failed } = await filesToDataUrls(files, room)
    if (urls.length > 0) {
      if (which === 'antes') setFotosAntes(prev => [...prev, ...urls].slice(0, MAX_FOTOS_LADO))
      else setFotosDespues(prev => [...prev, ...urls].slice(0, MAX_FOTOS_LADO))
    }
    if (failed > 0) {
      setSaveErr(failed === 1
        ? 'Una imagen no se pudo leer y se omitió.'
        : `${failed} imágenes no se pudieron leer y se omitieron.`)
    }
  }

  const removePhoto = (which: 'antes' | 'despues', idx: number) => {
    if (which === 'antes') setFotosAntes(prev => prev.filter((_, i) => i !== idx))
    else setFotosDespues(prev => prev.filter((_, i) => i !== idx))
  }

  const save = async () => {
    if (!detail) return
    setSaving(true); setSaveMsg(''); setSaveErr('')
    try {
      const payload: any = {
        estado,
        notas,
        progreso,
        fotosAntes,
        fotosDespues,
      }
      const data = await api(`/api/movil/ots/${detail.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
      setSaveMsg('Guardado y sincronizado con el sistema web.')
      // update local detail/list counts
      setDetail(prev => prev ? { ...prev, estado, notas, progreso, fotosAntes, fotosDespues, fotosAntesCount: fotosAntes.length, fotosDespuesCount: fotosDespues.length, updatedAt: data.ot?.updatedAt || prev.updatedAt } : prev)
      setOts(prev => prev.map(o => o.id === detail.id ? { ...o, estado, progreso, notas, fotosAntesCount: fotosAntes.length, fotosDespuesCount: fotosDespues.length } : o))
    } catch (e: any) {
      setSaveErr(e.message || 'Error al guardar')
    } finally {
      setSaving(false)
    }
  }

  const canCreate = !!((perfil?.permissions || []) as string[]).some(p => p === 'create' || p === 'admin')

  const openCreate = async () => {
    setNewTitulo(''); setNewTipo('Correctivo'); setNewPrioridad('Media'); setNewUbicacion('')
    setNewPropiedadId(''); setNewCentroCostoId(''); setNewDescripcion(''); setNewNotas(''); setNewTareas('')
    setNewFotosAntes([]); setNewFotosDespues([]); setCreateErr('')
    try {
      const idem = (typeof crypto !== 'undefined' && typeof (crypto as any).randomUUID === 'function')
        ? (crypto as any).randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`
      setCreateIdem(idem)
    } catch {
      setCreateIdem(`${Date.now()}-${Math.random().toString(36).slice(2)}`)
    }
    setCreating(true)
    try {
      const data = await api('/api/movil/catalogos')
      setPropiedades(data.propiedades || [])
      setCentrosCosto(data.centrosCosto || [])
    } catch { /* catálogos opcionales */ }
  }

  const addCreatePhotos = async (files: FileList | null, which: 'antes' | 'despues') => {
    if (!files || files.length === 0) return
    setCreateErr('')
    const actuales = which === 'antes' ? newFotosAntes.length : newFotosDespues.length
    const room = MAX_FOTOS_LADO - actuales
    if (room <= 0) {
      setCreateErr(`Máximo ${MAX_FOTOS_LADO} fotos por lado. Elimina alguna para agregar otra.`)
      return
    }
    const { urls, failed } = await filesToDataUrls(files, room)
    if (urls.length > 0) {
      if (which === 'antes') setNewFotosAntes(prev => [...prev, ...urls].slice(0, MAX_FOTOS_LADO))
      else setNewFotosDespues(prev => [...prev, ...urls].slice(0, MAX_FOTOS_LADO))
    }
    if (failed > 0) {
      setCreateErr(failed === 1
        ? 'Una imagen no se pudo leer y se omitió.'
        : `${failed} imágenes no se pudieron leer y se omitieron.`)
    }
  }

  const removeCreatePhoto = (which: 'antes' | 'despues', idx: number) => {
    if (which === 'antes') setNewFotosAntes(prev => prev.filter((_, i) => i !== idx))
    else setNewFotosDespues(prev => prev.filter((_, i) => i !== idx))
  }

  const submitCreate = async () => {
    if (!newTitulo.trim()) { setCreateErr('El título es requerido'); return }
    setCreatingSave(true); setCreateErr('')
    try {
      const tareas = newTareas.split('\n').map(s => s.trim()).filter(Boolean)
      const payload: any = {
        _clientIdempotency: createIdem,
        titulo: newTitulo.trim(),
        tipo: newTipo,
        prioridad: newPrioridad,
        ubicacion: newUbicacion.trim(),
        propiedadId: newPropiedadId || undefined,
        centroCostoId: newCentroCostoId || undefined,
        descripcion: newDescripcion.trim(),
        notas: newNotas.trim(),
        fotosAntes: newFotosAntes,
        fotosDespues: newFotosDespues,
        tareas,
      }
      const data = await api('/api/movil/ots', { method: 'POST', body: JSON.stringify(payload) })
      setCreating(false)
      await loadOts()
      if (data?.ot?.id) await openOt(data.ot.id)
    } catch (e: any) {
      setCreateErr(e.message || 'Error al crear OT')
    } finally {
      setCreatingSave(false)
    }
  }

  const visibleOts = useMemo(() => ots, [ots])

  if (booting) {
    return <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-600">Cargando...</div>
  }

  if (!perfil) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-teal-700 to-slate-900 flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-6">
          <div className="text-center mb-6">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-teal-700 text-white flex items-center justify-center text-2xl font-bold mb-3">OT</div>
            <h1 className="text-xl font-bold text-slate-900">CyJ Móvil</h1>
            <p className="text-sm text-slate-500 mt-1">Condominios CyJ · OT y Rondas QR</p>
          </div>
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Código de acceso</label>
              <input
                value={code}
                onChange={e => setCode(e.target.value.toUpperCase())}
                placeholder="Ej: AD01"
                autoCapitalize="characters"
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-lg tracking-widest font-semibold text-center focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            {needsPassword && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Contraseña</label>
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            )}
            {loginError && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{loginError}</div>}
            <button type="submit" disabled={loginLoading || !code.trim()} className="w-full rounded-xl bg-teal-700 text-white font-semibold py-3 disabled:opacity-50">
              {loginLoading ? 'Ingresando...' : 'Ingresar'}
            </button>
          </form>
          <p className="text-xs text-slate-400 mt-5 text-center">Usa tu código personal. Tus OT, fotos y lecturas de QR quedan registradas a tu nombre y código.</p>
        </div>
      </div>
    )
  }

  // CREATE VIEW
  if (creating) {
    return (
      <div className="min-h-screen bg-slate-50">
        <div className="sticky top-0 z-10 bg-teal-700 text-white px-4 py-3 flex items-center gap-3">
          <button onClick={() => setCreating(false)} className="px-2 py-1 rounded-lg bg-teal-800 text-sm">← Volver</button>
          <div className="flex-1 min-w-0">
            <div className="text-xs opacity-80">Nueva orden de trabajo</div>
            <div className="font-semibold truncate">Crear OT</div>
          </div>
        </div>

        <div className="p-4 space-y-4 max-w-2xl mx-auto pb-28">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Título *</label>
              <input value={newTitulo} onChange={e => setNewTitulo(e.target.value)} placeholder="Ej: Reparación de luminaria pasillo"
                className="w-full rounded-xl border border-slate-300 px-3 py-3 text-base focus:outline-none focus:ring-2 focus:ring-teal-600" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Tipo</label>
                <select value={newTipo} onChange={e => setNewTipo(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white">
                  {['Correctivo', 'Preventivo', 'Mejora', 'Emergencia'].map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Prioridad</label>
                <select value={newPrioridad} onChange={e => setNewPrioridad(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white">
                  {['Urgente', 'Alta', 'Media', 'Baja'].map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Ubicación</label>
              <input value={newUbicacion} onChange={e => setNewUbicacion(e.target.value)} placeholder="Ej: Torre B, piso 3"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600" />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Propiedad / Unidad (opcional)</label>
              <select value={newPropiedadId} onChange={e => setNewPropiedadId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white">
                <option value="">Sin propiedad</option>
                {propiedades.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Centro de costo (opcional)</label>
              <select value={newCentroCostoId} onChange={e => setNewCentroCostoId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm bg-white">
                <option value="">Sin centro de costo</option>
                {centrosCosto.map(c => <option key={c.id} value={c.id}>{c.codigo} - {c.nombre}</option>)}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Descripción</label>
              <textarea value={newDescripcion} onChange={e => setNewDescripcion(e.target.value)} rows={3}
                placeholder="Describe el trabajo a realizar..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600" />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Tareas (una por línea, opcional)</label>
              <textarea value={newTareas} onChange={e => setNewTareas(e.target.value)} rows={3}
                placeholder={'Revisar tablero\nCambiar ampolleta'}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600" />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Notas</label>
              <textarea value={newNotas} onChange={e => setNewNotas(e.target.value)} rows={2}
                placeholder="Observaciones adicionales (opcional)"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600" />
            </div>
          </div>

          {/* FOTOS ANTES */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-slate-800">Fotos ANTES</div>
                <div className="text-xs text-slate-500">{newFotosAntes.length} foto(s)</div>
              </div>
              <button onClick={() => newBeforeRef.current?.click()} className="px-3 py-2 rounded-xl bg-sky-600 text-white text-sm font-medium">+ Agregar</button>
              <input ref={newBeforeRef} type="file" accept="image/*" multiple className="hidden"
                onChange={e => { addCreatePhotos(e.target.files, 'antes'); e.target.value = '' }} />
            </div>
            {newFotosAntes.length === 0 ? (
              <div className="text-sm text-slate-400 border border-dashed border-slate-200 rounded-xl p-4 text-center">Sin fotos de antes</div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {newFotosAntes.map((src, i) => (
                  <div key={i} className="relative">
                    <img src={src} alt={`Antes ${i + 1}`} className="w-full h-24 object-cover rounded-lg border border-slate-200" />
                    <button onClick={() => removeCreatePhoto('antes', i)} className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-red-600 text-white text-xs">×</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* FOTOS DESPUES */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-slate-800">Fotos DESPUÉS (opcional)</div>
                <div className="text-xs text-slate-500">{newFotosDespues.length} foto(s)</div>
              </div>
              <button onClick={() => newAfterRef.current?.click()} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-sm font-medium">+ Agregar</button>
              <input ref={newAfterRef} type="file" accept="image/*" multiple className="hidden"
                onChange={e => { addCreatePhotos(e.target.files, 'despues'); e.target.value = '' }} />
            </div>
            {newFotosDespues.length === 0 ? (
              <div className="text-sm text-slate-400 border border-dashed border-slate-200 rounded-xl p-4 text-center">Sin fotos de después</div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {newFotosDespues.map((src, i) => (
                  <div key={i} className="relative">
                    <img src={src} alt={`Después ${i + 1}`} className="w-full h-24 object-cover rounded-lg border border-slate-200" />
                    <button onClick={() => removeCreatePhoto('despues', i)} className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-red-600 text-white text-xs">×</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {createErr && <div className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2">{createErr}</div>}
        </div>

        <div className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur border-t border-slate-200 p-3">
          <div className="max-w-2xl mx-auto flex gap-2">
            <button onClick={() => setCreating(false)} disabled={creatingSave} className="px-4 py-3 rounded-xl border border-slate-300 text-slate-700 font-medium">Cancelar</button>
            <button onClick={submitCreate} disabled={creatingSave || !newTitulo.trim()} className="flex-1 py-3 rounded-xl bg-teal-700 text-white font-semibold disabled:opacity-50">
              {creatingSave ? 'Creando...' : 'Crear OT y sincronizar'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // DETAIL VIEW
  if (selectedId) {
    return (
      <div className="min-h-screen bg-slate-50">
        <div className="sticky top-0 z-10 bg-teal-700 text-white px-4 py-3 flex items-center gap-3">
          <button onClick={() => { setSelectedId(null); setDetail(null); loadOts() }} className="px-2 py-1 rounded-lg bg-teal-800 text-sm">← Volver</button>
          <div className="flex-1 min-w-0">
            <div className="text-xs opacity-80">{detail?.otNum || 'OT'}</div>
            <div className="font-semibold truncate">{detail?.titulo || 'Cargando...'}</div>
          </div>
        </div>

        {loadingDetail || !detail ? (
          <div className="p-6 text-center text-slate-500">Cargando OT...</div>
        ) : (
          <div className="p-4 space-y-4 max-w-2xl mx-auto pb-28">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <div className="flex flex-wrap gap-2 items-center">
                <span className={`text-xs px-2 py-1 rounded-full border font-medium ${estadoColor(estado)}`}>{estado}</span>
                {detail.prioridad && <span className={`text-xs font-semibold ${prioridadColor(detail.prioridad)}`}>Prioridad {detail.prioridad}</span>}
                {detail.tipo && <span className="text-xs text-slate-500">{detail.tipo}</span>}
              </div>
              {detail.ubicacion && <div className="text-sm text-slate-600">📍 {detail.ubicacion}</div>}
              {detail.propiedad?.nombre && <div className="text-sm text-slate-600">🏢 {detail.propiedad.nombre}</div>}
              {detail.asignado?.nombre && <div className="text-sm text-slate-600">👷 {detail.asignado.nombre}</div>}
              {detail.descripcion && <p className="text-sm text-slate-700 whitespace-pre-wrap">{detail.descripcion}</p>}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="font-semibold text-slate-800">Estado del trabajo</div>
              <div className="grid grid-cols-2 gap-2">
                {['Pendiente', 'En Progreso', 'Completado', 'Cancelado'].map(s => (
                  <button key={s} onClick={() => { setEstado(s); if (s === 'Completado') setProgreso(100); if (s === 'Pendiente') setProgreso(0); }}
                    className={`py-2 px-3 rounded-xl text-sm font-medium border ${estado === s ? 'bg-teal-700 text-white border-teal-700' : 'bg-white text-slate-700 border-slate-200'}`}>
                    {s}
                  </button>
                ))}
              </div>
              <div>
                <label className="text-sm text-slate-600">Avance: {progreso}%</label>
                <input type="range" min={0} max={100} value={progreso} onChange={e => setProgreso(Number(e.target.value))} className="w-full" />
              </div>
              <div>
                <label className="block text-sm text-slate-600 mb-1">Notas / observaciones</label>
                <textarea value={notas} onChange={e => setNotas(e.target.value)} rows={3}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600" placeholder="Escribe observaciones del trabajo..." />
              </div>
            </div>

            {/* FOTOS ANTES */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-800">Fotos ANTES</div>
                  <div className="text-xs text-slate-500">{fotosAntes.length} foto(s)</div>
                </div>
                <button onClick={() => beforeInputRef.current?.click()} className="px-3 py-2 rounded-xl bg-sky-600 text-white text-sm font-medium">+ Agregar</button>
                <input ref={beforeInputRef} type="file" accept="image/*" multiple className="hidden"
                  onChange={e => { addPhotos(e.target.files, 'antes'); e.target.value = '' }} />
              </div>
              {fotosAntes.length === 0 ? (
                <div className="text-sm text-slate-400 border border-dashed border-slate-200 rounded-xl p-4 text-center">Sin fotos de antes</div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {fotosAntes.map((src, i) => (
                    <div key={i} className="relative">
                      <img src={src} alt={`Antes ${i + 1}`} className="w-full h-24 object-cover rounded-lg border border-slate-200" />
                      <button onClick={() => removePhoto('antes', i)} className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-red-600 text-white text-xs">×</button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* FOTOS DESPUES */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-800">Fotos DESPUÉS</div>
                  <div className="text-xs text-slate-500">{fotosDespues.length} foto(s)</div>
                </div>
                <button onClick={() => afterInputRef.current?.click()} className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-sm font-medium">+ Agregar</button>
                <input ref={afterInputRef} type="file" accept="image/*" multiple className="hidden"
                  onChange={e => { addPhotos(e.target.files, 'despues'); e.target.value = '' }} />
              </div>
              {fotosDespues.length === 0 ? (
                <div className="text-sm text-slate-400 border border-dashed border-slate-200 rounded-xl p-4 text-center">Sin fotos de después</div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {fotosDespues.map((src, i) => (
                    <div key={i} className="relative">
                      <img src={src} alt={`Después ${i + 1}`} className="w-full h-24 object-cover rounded-lg border border-slate-200" />
                      <button onClick={() => removePhoto('despues', i)} className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-red-600 text-white text-xs">×</button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {detail.tareas && detail.tareas.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
                <div className="font-semibold text-slate-800">Tareas ({detail.tareas.length})</div>
                {detail.tareas.map(t => (
                  <div key={t.id} className="text-sm text-slate-700 flex items-start gap-2">
                    <span className={`mt-0.5 inline-block w-2 h-2 rounded-full ${t.estado === 'Completado' || t.ok ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                    <span>{t.descripcion}</span>
                  </div>
                ))}
                <p className="text-xs text-slate-400">Las tareas se administran en el sistema web.</p>
              </div>
            )}

            {saveErr && <div className="text-sm text-red-700 bg-red-50 border border-red-100 rounded-xl px-3 py-2">{saveErr}</div>}
            {saveMsg && <div className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2">{saveMsg}</div>}
          </div>
        )}

        <div className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur border-t border-slate-200 p-3">
          <div className="max-w-2xl mx-auto flex gap-2">
            <button onClick={() => openOt(selectedId)} disabled={loadingDetail || saving} className="px-4 py-3 rounded-xl border border-slate-300 text-slate-700 font-medium">Recargar</button>
            <button onClick={save} disabled={saving || loadingDetail || !detail} className="flex-1 py-3 rounded-xl bg-teal-700 text-white font-semibold disabled:opacity-50">
              {saving ? 'Guardando...' : 'Guardar y sincronizar'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // LIST VIEW
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="sticky top-0 z-10 bg-teal-700 text-white px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs opacity-80">Condominios CyJ</div>
            <div className="font-bold text-lg leading-tight">OT Móvil</div>
          </div>
          <div className="text-right">
            <div className="text-xs opacity-80">Sesión</div>
            <div className="text-sm font-medium truncate max-w-[140px]">{perfil.name}</div>
            {perfil.accessCode && (
              <div className="text-[11px] opacity-90 font-mono">Código {perfil.accessCode}</div>
            )}
          </div>
        </div>

        {/* Navegación OT / Rondas QR */}
        <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-teal-800/70 p-1">
          <button
            onClick={() => setModo('ot')}
            className={`py-2 rounded-lg text-sm font-semibold ${modo === 'ot' ? 'bg-white text-teal-800' : 'text-white/90'}`}
          >
            Órdenes de Trabajo
          </button>
          <button
            onClick={() => setModo('qr')}
            className={`py-2 rounded-lg text-sm font-semibold ${modo === 'qr' ? 'bg-white text-teal-800' : 'text-white/90'}`}
          >
            Escanear QR
          </button>
        </div>

        {modo === 'ot' && (
          <>
            <div className="mt-3 flex gap-2">
              <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar OT, título, ubicación..."
                className="flex-1 rounded-xl px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400" />
              <button onClick={loadOts} className="px-3 py-2 rounded-xl bg-teal-800 text-sm font-medium">Buscar</button>
            </div>
            <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
              {[
                ['all', 'Todas'],
                ['Pendiente', 'Pendientes'],
                ['En Progreso', 'En progreso'],
                ['Completado', 'Completadas'],
              ].map(([v, label]) => (
                <button key={v} onClick={() => setFiltroEstado(v)} className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap ${filtroEstado === v ? 'bg-white text-teal-800' : 'bg-teal-800/60 text-white'}`}>
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="p-3 max-w-2xl mx-auto space-y-3 pb-20">
        <div className="flex items-center justify-between text-xs text-slate-500 px-1">
          <span>
            {modo === 'qr'
              ? 'Rondas QR · registra puntos de control con tu código'
              : (loadingOts ? 'Cargando...' : `${visibleOts.length} OT(s)`)}
          </span>
          <button onClick={logout} className="text-red-600 font-medium">Cerrar sesión</button>
        </div>

        {modo === 'qr' ? (
          <>
            {ingreso && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-3 py-2 text-xs">
                Ingreso registrado: <span className="font-semibold">{ingreso.nombre}</span> · Código <span className="font-mono font-bold">{ingreso.codigo}</span> · {new Date(ingreso.at).toLocaleString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}
              </div>
            )}
            <QrScanPanel
              perfil={perfil}
              api={api}
              onSessionExpired={() => { clearSession(); setPerfil(null) }}
            />
          </>
        ) : (
          <>
            {!loadingOts && visibleOts.length === 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-slate-500">
                No hay órdenes de trabajo para mostrar.
              </div>
            )}

            {visibleOts.map(ot => (
              <button key={ot.id} onClick={() => openOt(ot.id)} className="w-full text-left bg-white rounded-2xl border border-slate-200 p-4 shadow-sm active:scale-[0.99]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs text-slate-500 font-medium">{ot.otNum}</div>
                    <div className="font-semibold text-slate-900 leading-snug">{ot.titulo}</div>
                  </div>
                  <span className={`shrink-0 text-[11px] px-2 py-1 rounded-full border font-medium ${estadoColor(ot.estado)}`}>{ot.estado}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                  {ot.ubicacion && <span>📍 {ot.ubicacion}</span>}
                  {ot.asignado?.nombre && <span>👷 {ot.asignado.nombre}</span>}
                </div>
                <div className="mt-3 flex items-center gap-3 text-xs">
                  <span className="px-2 py-1 rounded-md bg-sky-50 text-sky-700 border border-sky-100">Antes: {ot.fotosAntesCount || 0}</span>
                  <span className="px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-100">Después: {ot.fotosDespuesCount || 0}</span>
                  {typeof ot.progreso === 'number' && <span className="text-slate-500 ml-auto">{ot.progreso}%</span>}
                </div>
              </button>
            ))}
          </>
        )}
      </div>

      {modo === 'ot' && canCreate && (
        <button onClick={openCreate}
          className="fixed bottom-14 right-4 z-20 px-5 py-4 rounded-2xl bg-teal-700 text-white font-bold shadow-lg shadow-teal-900/30 active:scale-95">
          + Nueva OT
        </button>
      )}

      <div className="fixed bottom-0 left-0 right-0 bg-white/95 border-t border-slate-200 px-4 py-2 text-center text-[11px] text-slate-500">
        {modo === 'qr'
          ? 'Rondas QR · Escaneo con cámara · Registra quién y con qué código'
          : 'Sincroniza solo OT · Fotos antes/después · Conectado al sistema web'}
      </div>
    </div>
  )
}
