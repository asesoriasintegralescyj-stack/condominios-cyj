'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { Wifi, WifiOff, RefreshCw, Users, Clock, MapPin, Eye, EyeOff, Save, Camera, Download, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Loader2, X, Building2, User, AlertTriangle, Cloud, Globe, BarChart3, Calendar } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { toast } from 'sonner'
import {
  workeraApi,
  setConnectionMode,
  getConnectionMode,
  getCredentials,
  setCredentials,
  hasCredentials as checkHasCredentials,
  type ConnectionMode,
  type WorkeraEmployee,
  type WorkeraAttendanceRecord,
  type WorkeraBranchOffice,
  ATTENDANCE_TYPE_LABELS,
  ORIGIN_LABELS,
} from '@/lib/workera-api'

// ============================================
// Tipos de estado de conexión
// ============================================
interface DiagResult {
  status: string
  runtime: string
  timestamp: string
  apiBase: string
  credentials: string
  cacheSize: number
  edgeLocation: { country: string; city: string }
}

interface ConnectionState {
  status: 'idle' | 'testing' | 'connected' | 'error'
  diag?: DiagResult
  geoTest?: { geoTest: string; data?: unknown; error?: string }
  error?: string
}

// ============================================
// Horarios (desde Excel adjunto)
// ============================================
const DEFAULT_SCHEDULES: Record<string, Record<string, Record<string,string>>> = {"Cesar Adasme":{"Turno 1":{"Lunes":"08:00 a 18:00","Martes":"08:00 a 17:00","Miércoles":"08:00 a 17:00","Jueves":"08:00 a 18:00","Viernes":"08:00 a 17:00","Sábado":"Libre"},"Turno 2":{"Lunes":"08:00 a 17:00","Martes":"08:00 a 16:10","Miércoles":"08:00 a 16:10","Jueves":"08:00 a 17:00","Viernes":"08:00 a 17:00","Sábado":"08:00 a 11:40"}},"Erik Arteaga":{"Turno 1":{"Lunes":"08:00 a 18:00","Martes":"08:00 a 17:00","Miércoles":"08:00 a 18:00","Jueves":"08:00 a 17:00","Viernes":"08:00 a 17:00","Sábado":"Libre"},"Turno 2":{"Lunes":"08:00 a 17:00","Martes":"08:00 a 16:10","Miércoles":"08:00 a 17:00","Jueves":"08:00 a 16:10","Viernes":"08:00 a 16:10","Sábado":"08:00 a 11:40"}},"Marie Dornei":{"Turno 1":{"Lunes":"08:00 a 18:00","Martes":"08:00 a 18:00","Miércoles":"08:00 a 18:00","Jueves":"08:00 a 17:00","Viernes":"08:00 a 16:00","Sábado":"Libre"},"Turno 2":{"Lunes":"08:00 a 17:00","Martes":"08:00 a 16:10","Miércoles":"08:00 a 17:00","Jueves":"08:00 a 16:10","Viernes":"08:00 a 16:10","Sábado":"08:00 a 11:40"}},"Jeantelus Fleurissaint":{"Turno 1":{"Lunes":"08:00 a 18:00","Martes":"08:00 a 17:00","Miércoles":"08:00 a 18:00","Jueves":"08:00 a 17:00","Viernes":"08:00 a 17:00","Sábado":"Libre"},"Turno 2":{"Lunes":"08:00 a 17:00","Martes":"08:00 a 16:10","Miércoles":"08:00 a 17:00","Jueves":"08:00 a 16:10","Viernes":"08:00 a 16:10","Sábado":"08:00 a 11:40"}},"Francisco Fuentes":{"Normal":{"Lunes":"09:00 a 18:30","Martes":"09:00 a 18:30","Miércoles":"09:00 a 18:30","Jueves":"09:00 a 18:30","Viernes":"08:00 a 16:30","Sábado":"Libre"},"Escolar":{"Lunes":"08:00 a 17:30","Martes":"08:00 a 17:30","Miércoles":"08:00 a 17:30","Jueves":"08:00 a 17:30","Viernes":"08:00 a 15:30","Sábado":"Libre"}},"Chris Godoy":{"Turno 1":{"Lunes":"08:00 a 18:00","Martes":"08:00 a 18:00","Miércoles":"08:00 a 18:00","Jueves":"08:00 a 17:00","Viernes":"08:00 a 16:00","Sábado":"Libre"},"Turno 2":{"Lunes":"08:00 a 17:00","Martes":"08:00 a 17:00","Miércoles":"08:00 a 17:00","Jueves":"08:00 a 16:10","Viernes":"08:00 a 16:10","Sábado":"08:00 a 11:40"}},"Pablo Toro":{"Turno 1":{"Lunes":"08:00 a 18:00","Martes":"08:00 a 17:00","Miércoles":"08:00 a 18:00","Jueves":"08:00 a 17:00","Viernes":"08:00 a 17:00","Sábado":"Libre"},"Turno 2":{"Lunes":"08:00 a 17:00","Martes":"08:00 a 16:10","Miércoles":"08:00 a 17:00","Jueves":"08:00 a 16:10","Viernes":"08:00 a 16:10","Sábado":"08:00 a 11:40"}},"Alfredo Muñoz":{"Turno 1":{"Lunes":"07:00 a 15:00","Martes":"07:00 a 15:00","Miércoles":"07:00 a 15:00","Jueves":"07:00 a 15:00","Viernes":"07:00 a 15:00","Sábado":"07:00 a 15:00"},"Turno 2":{"Lunes":"07:00 a 15:00","Martes":"07:00 a 15:00","Miércoles":"07:00 a 15:00","Jueves":"07:00 a 15:00","Viernes":"07:00 a 15:00","Sábado":"13:00 a 21:00"}},"Luis Garcia":{"Turno 1":{"Lunes":"13:00 a 21:00","Martes":"13:00 a 21:00","Miércoles":"13:00 a 21:00","Jueves":"13:00 a 21:00","Viernes":"13:00 a 21:00","Sábado":"07:00 a 15:00"},"Turno 2":{"Lunes":"13:00 a 21:00","Martes":"13:00 a 21:00","Miércoles":"13:00 a 21:00","Jueves":"13:00 a 21:00","Viernes":"13:00 a 21:00","Sábado":"13:00 a 21:00"}},"Luis Torres":{"Turno 1":{"Lunes":"08:00 a 18:00","Martes":"08:00 a 17:00","Miércoles":"08:00 a 17:00","Jueves":"08:00 a 18:00","Viernes":"08:00 a 17:00","Sábado":"Libre"}},"Jose Venegas":{"Turno 1":{"Lunes":"08:00 a 18:00","Martes":"08:00 a 18:00","Miércoles":"08:00 a 18:00","Jueves":"08:00 a 17:00","Viernes":"08:00 a 16:00","Sábado":"Libre"}},"Carlos Zamorano":{"Turno 1":{"Lunes":"08:00 a 18:00","Martes":"08:00 a 18:00","Miércoles":"08:00 a 18:00","Jueves":"08:00 a 17:00","Viernes":"08:00 a 16:00","Sábado":"Libre"}},"Macario Manriquez":{"Turno 1":{"Lunes":"08:00 a 17:00","Martes":"08:00 a 17:00","Miércoles":"08:00 a 17:00","Jueves":"08:00 a 16:10","Viernes":"08:00 a 16:10","Sábado":"08:00 a 11:40"}}};

const DAY_NAME_ES = ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'];
function formatDayLabel(d: Date){ try { return `${DAY_NAME_ES[d.getDay()]} ${d.toLocaleDateString('es-CL')}` } catch { return d.toLocaleDateString('es-CL') } }
function getISOWeek(d: Date){
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(),0,1));
  return Math.ceil((((date.getTime()-yearStart.getTime())/86400000)+1)/7);
}
function pickTurnoForDate(sched: Record<string, Record<string,string>>, date: Date, selected: string){
  const keys = Object.keys(sched||{});
  if(!keys.length) return { turnoKey: selected, turnoMap: {} as Record<string,string> };
  // explicit selection
  if(selected && selected !== 'Auto' && sched[selected]) return { turnoKey: selected, turnoMap: sched[selected] };
  // if only one schedule (Normal/Escolar) use it
  if(keys.length === 1) return { turnoKey: keys[0], turnoMap: sched[keys[0]] };
  // prefer Normal/Escolar if present and no Turno 1/2 mix
  const hasTurnos = keys.some(k=>/turno\s*1/i.test(k)) && keys.some(k=>/turno\s*2/i.test(k));
  if(hasTurnos){
    const week = getISOWeek(date);
    const useTurno1 = week % 2 === 1; // odd weeks Turno 1, even Turno 2
    const t1 = keys.find(k=>/turno\s*1/i.test(k)) || keys[0];
    const t2 = keys.find(k=>/turno\s*2/i.test(k)) || keys[1] || keys[0];
    const turnoKey = useTurno1 ? t1 : t2;
    return { turnoKey, turnoMap: sched[turnoKey] || {} };
  }
  // fallback
  const k = sched['Normal'] ? 'Normal' : keys[0];
  return { turnoKey: k, turnoMap: sched[k] || {} };
}
function normalizeName(v:string){
  try { return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim(); }
  catch { return String(v||'').toLowerCase().replace(/\s+/g,' ').trim(); }
}
function levSimilarity(a:string,b:string){
  if(a===b) return 1;
  const m=a.length,n=b.length;
  if(!m||!n) return 0;
  const dp:number[] = new Array(n+1);
  for(let j=0;j<=n;j++) dp[j]=j;
  for(let i=1;i<=m;i++){ let prev=dp[0]; dp[0]=i; for(let j=1;j<=n;j++){ const tmp=dp[j]; dp[j]=Math.min(dp[j]+1, dp[j-1]+1, prev + (a[i-1]===b[j-1]?0:1)); prev=tmp; } }
  return 1 - dp[n]/Math.max(m,n);
}
function tokenMatches(a:string,b:string){
  if(!a||!b) return false;
  if(a===b) return true;
  if(a.length>=3 && b.length>=3 && (a.startsWith(b)||b.startsWith(a))) return true;
  return levSimilarity(a,b) >= 0.8;
}
function findScheduleForWorker(name:string, schedules:any){
  const src = schedules || DEFAULT_SCHEDULES;
  const nt = normalizeName(name).split(' ').filter((t:string)=>t.length>1);
  let best:{key:string,sched:any}|null = null;
  let bestScore = 0;
  for(const k of Object.keys(src||{})){
    const kt = normalizeName(k).split(' ').filter((t:string)=>t.length>1);
    if(!kt.length) continue;
    let matched = 0;
    for(const t of kt){ if(nt.some((w:string)=>tokenMatches(w,t))) matched++; }
    if(matched===0) continue;
    const first = kt[0];
    const last = kt[kt.length-1];
    const firstMatch = nt.length>0 && tokenMatches(nt[0], first);
    const lastExact = nt.includes(last);
    const lastFuzzy = nt.some((w:string)=>tokenMatches(w,last));
    let score = matched;
    if(lastExact) score += 1; else if(lastFuzzy) score += 0.5;
    const strong = matched >= 2 || (kt.length >= 2 && firstMatch && lastFuzzy);
    if(strong && score > bestScore){ bestScore = score; best = { key: k, sched: src[k] }; }
  }
  return best;
}
function parseScheduleRange(v:string){
  if(!v) return null;
  const str = String(v).trim();
  if(!str || /^libre$/i.test(str) || /descanso/i.test(str)) return null;
  const m = str.match(/^(\d{1,2}):(\d{2})\s*(?:a|al|hasta|-|–|—|to)\s*(\d{1,2}):(\d{2})/i);
  if(!m) return null;
  const pad = (h:string,mn:string)=>String(Number(h)).padStart(2,'0')+':'+String(Number(mn)).padStart(2,'0');
  return { start: pad(m[1],m[2]), end: pad(m[3],m[4]) };
}



// ============================================
// WorkeraTab Component
// ============================================

const SCHEDULES_KEY = 'workera_schedules_v1'
const ACTIVE_TURNO_KEY = 'workera_active_turno_v1'
function loadSchedules(){ if(typeof window==='undefined') return DEFAULT_SCHEDULES as any; try { const raw = localStorage.getItem(SCHEDULES_KEY); if(raw){ const parsed = JSON.parse(raw); if(parsed && typeof parsed==='object') return { ...DEFAULT_SCHEDULES, ...parsed } } } catch {} return DEFAULT_SCHEDULES as any }
function saveSchedules(data:any){ if(typeof window!=='undefined') localStorage.setItem(SCHEDULES_KEY, JSON.stringify(data)) }
function loadActiveTurnos(){ if(typeof window==='undefined') return {} as any; try { return JSON.parse(localStorage.getItem(ACTIVE_TURNO_KEY)||'{}') || {} } catch { return {} as any } }
function saveActiveTurnos(data:any){ if(typeof window!=='undefined') localStorage.setItem(ACTIVE_TURNO_KEY, JSON.stringify(data)) }
export default function WorkeraTab() {
  const [connection, setConnection] = useState<ConnectionState>({ status: 'idle' })
  const [hasCreds, setHasCreds] = useState<boolean>(()=>{ try { const c = getCredentials(); return !!(c?.apiUser && c?.apiKey) } catch { return false } })
  const [connectionMode, setConnectionModeState] = useState<ConnectionMode>(getConnectionMode())
  const currentMode = connectionMode
  const [mainTab, setMainTab] = useState<'dashboard'|'empleados'|'config'|'conexion'>('dashboard')
  const [schedules, setSchedules] = useState<Record<string, Record<string, Record<string,string>>>>(() => loadSchedules() as any)
  const [activeTurnos, setActiveTurnos] = useState<Record<string,string>>(() => loadActiveTurnos())
  const [newWorkerName, setNewWorkerName] = useState('')
  const [newTurnoName, setNewTurnoName] = useState('Turno 1')
  const autoReportDone = useRef(false)
  const generateMonthlyReportRef = useRef<(m?:string,y?:string,opts?:{auto?:boolean}) => Promise<void>>(async () => {})
  const [activeTab, setActiveTab] = useState<'employees' | 'attendance'>('employees')

  // Employees
  const [employees, setEmployees] = useState<WorkeraEmployee[]>([])
  const [employeesPage, setEmployeesPage] = useState(1)
  const [employeesTotalPages, setEmployeesTotalPages] = useState(1)
  const [employeesTotal, setEmployeesTotal] = useState(0)
  const [employeesSearch, setEmployeesSearch] = useState('')
  const [empSearch, setEmpSearch] = useState('')
  const [empStatusFilter, setEmpStatusFilter] = useState('all')
  const empPage = employeesPage
  const setEmpPage = setEmployeesPage
  const empTotalPages = employeesTotalPages
  const empTotal = employeesTotal
  const [employeesLoading, setEmployeesLoading] = useState(false)

  // Branches
  const [branches, setBranches] = useState<WorkeraBranchOffice[]>([])
  const [selectedBranch, setSelectedBranch] = useState<string>('')
  const [branchesLoading, setBranchesLoading] = useState(false)

  // Attendance
  const [attendance, setAttendance] = useState<WorkeraAttendanceRecord[]>([])
  const [attendancePage, setAttendancePage] = useState(1)
  const [attendanceTotalPages, setAttendanceTotalPages] = useState(1)
  const [attendanceTotal, setAttendanceTotal] = useState(0)
  const [attendanceLoading, setAttendanceLoading] = useState(false)
  const [selectedEmployeeCode, setSelectedEmployeeCode] = useState<string>('')
  const [dateFrom, setDateFrom] = useState(() => {
    const d = new Date()
    d.setDate(1)
    return d.toISOString().split('T')[0]
  })
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().split('T')[0])

  // Detail dialog
  const [selectedAttendance, setSelectedAttendance] = useState<WorkeraAttendanceRecord | null>(null)

  // Config collapsible
  const [configOpen, setConfigOpen] = useState(true)
  const [apiUserInput, setApiUserInput] = useState(() => getCredentials()?.apiUser || '')
  const [apiKeyInput, setApiKeyInput] = useState(() => getCredentials()?.apiKey || '')

  // Reporte mensual
  const [reportMonth, setReportMonth] = useState(() => String(new Date().getMonth() + 1).padStart(2, '0'))
  const [reportYear, setReportYear] = useState(() => String(new Date().getFullYear()))
  const [toleranceMinutes, setToleranceMinutes] = useState(10)
  const [expectedEntryTime, setExpectedEntryTime] = useState('08:00')
  const [shiftHours, setShiftHours] = useState(12)
  const [workDaysCycle, setWorkDaysCycle] = useState(4)
  const [restDaysCycle, setRestDaysCycle] = useState(4)
  const [cycleStartDate, setCycleStartDate] = useState('')
  const [selectedTurno, setSelectedTurno] = useState('Auto')
  const [reportLoading, setReportLoading] = useState(false)
  const [reportRows, setReportRows] = useState<any[]>([])
  const [reportWorkerFilter, setReportWorkerFilter] = useState('all')
  const [reportStatusFilter, setReportStatusFilter] = useState<'all'|'atraso'|'ausencia'|'en_horario'>('all')

  // Test connection
  const handleTestConnection = useCallback(async () => {
    // Guardar automáticamente lo que esté en los inputs antes de probar
    const u = apiUserInput.trim()
    const k = apiKeyInput.trim()
    if (u || k) { setCredentials({ apiUser: u, apiKey: k }); try { await fetch('/api/workera/credentials',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({apiUser:u,apiKey:k})}) } catch {} }
    setConnection({ status: 'testing' })
    try {
      const result = await workeraApi.getBranchOffices(1)
      setConnection({
        status: 'connected',
        diag: {
          status: 'ok',
          runtime: connectionMode,
          timestamp: new Date().toISOString(),
          apiBase: connectionMode === 'direct' ? 'https://workera.com/apiClient/v1' : (connectionMode === 'cloudflare' ? 'Cloudflare Worker' : '/api/workera/proxy'),
          credentials: checkHasCredentials() ? 'localStorage' : 'server/env (proxy)',
          cacheSize: 0,
          edgeLocation: { country: 'n/a', city: 'n/a' },
        },
        geoTest: { geoTest: 'OK', data: result },
      })
      toast.success(`Conexión exitosa (modo: ${connectionMode})`)
    } catch (err: any) {
      const msg = err?.message || 'Error desconocido'
      const isGeo = !!err?.geoBlocked || /geo|406|country|cloudfront/i.test(msg)
      const isAuth = err?.status === 401 || /credencial|401|unauthorized/i.test(msg)
      setConnection({
        status: 'error',
        error: isGeo
          ? `Geo-block en modo ${connectionMode}. ${msg}`
          : isAuth
            ? `Credenciales faltantes/inválidas. ${msg}`
            : msg,
        geoTest: { geoTest: 'FAILED', error: msg },
      })
      toast.error(isGeo ? `Geo-block (${connectionMode}). Prueba otro modo.` : isAuth ? 'Configura API_USER/API_KEY de Workera.' : `Error: ${msg}`)
    }
  }, [connectionMode, apiUserInput, apiKeyInput])

  const loadServerCredentials = useCallback(async () => {
    try {
      const res = await fetch('/api/workera/credentials', { cache: 'no-store' })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || `Error ${res.status}`)
      if (!data?.apiUser || !data?.apiKey) throw new Error('El servidor no devolvió credenciales')
      setCredentials({ apiUser: data.apiUser, apiKey: data.apiKey })
      toast.success('Credenciales cargadas desde servidor')
    } catch (err: any) {
      toast.error(`No se pudieron cargar credenciales del servidor: ${err.message}`)
    }
  }, [])

  // Load employees
  const loadEmployees = useCallback(async (page: number, branchOverride?: string) => {
    setEmployeesLoading(true)
    try {
      const branch = (branchOverride ?? selectedBranch)
      const base = { employees: employeesSearch || undefined, branchOffice: branch && branch !== 'all' ? branch : undefined }
      if (page === -1) {
        let p = 1; let totalPages = 1; const all: WorkeraEmployee[] = []
        while (p <= totalPages && p <= 80) {
          const result = await workeraApi.getEmployees({ ...base, page: p })
          const data = Array.isArray(result?.data) ? result.data : []
          all.push(...data)
          totalPages = Number(result?.totalPages || 1)
          p++
        }
        const uniq = Array.from(new Map(all.map(e => [String((e as any).code || (e as any).identification || (e.name||'')+' '+(e.lastName||'')), e])).values())
        setEmployees(uniq as any)
        setEmployeesPage(1)
        setEmployeesTotalPages(1)
        setEmployeesTotal(uniq.length)
      } else {
        const result = await workeraApi.getEmployees({ ...base, page })
        setEmployees(result.data || [])
        setEmployeesPage(result.page)
        setEmployeesTotalPages(result.totalPages)
        setEmployeesTotal(result.totalResult)
      }
    } catch (err: any) {
      toast.error(`Error empleados: ${err.message}`)
    } finally {
      setEmployeesLoading(false)
    }
  }, [employeesSearch, selectedBranch])

  const loadBranches = useCallback(async () => {
    setBranchesLoading(true)
    try {
      const result = await workeraApi.getBranchOffices(1)
      setBranches(result.data || [])
    } catch {
      // silent
    } finally {
      setBranchesLoading(false)
    }
  }, [])

  // Load attendance
  const loadAttendance = useCallback(async (page: number, opts?: { branch?: string; employee?: string }) => {
    setAttendanceLoading(true)
    try {
      const branch = opts?.branch ?? selectedBranch
      const employee = opts?.employee ?? selectedEmployeeCode
      const result = await workeraApi.getAttendance({
        start: dateFrom,
        end: dateTo,
        page,
        employees: employee || undefined,
        branchOffice: branch && branch !== 'all' ? branch : undefined,
      })
      setAttendance(result.data || [])
      setAttendancePage(result.page)
      setAttendanceTotalPages(result.totalPages)
      setAttendanceTotal(result.totalResult)
    } catch (err: any) {
      toast.error(`Error asistencia: ${err.message}`)
    } finally {
      setAttendanceLoading(false)
    }
  }, [dateFrom, dateTo, selectedEmployeeCode, selectedBranch])

  // Auto-cargar credenciales desde servidor y conectar SIEMPRE
  useEffect(() => {
    (async () => {
      try {
        const local = getCredentials()
        if (!local?.apiUser || !local?.apiKey) {
          const r = await fetch('/api/workera/credentials')
          if (r.ok) {
            const d = await r.json()
            if (d?.configured && d.apiUser && d.apiKey) {
              setCredentials({ apiUser: d.apiUser, apiKey: d.apiKey })
              setApiUserInput(d.apiUser)
              setApiKeyInput(d.apiKey)
              setHasCreds(true)
            }
          }
        } else {
          setHasCreds(true)
        }
      } catch {}
      setTimeout(() => { handleTestConnection() }, 200)
    })()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-load on connect
  useEffect(() => {
    if (connection.status === 'connected') {
      loadBranches()
      loadEmployees(-1)
    }
  }, [connection.status, loadBranches, loadEmployees])

  // Auto-generar reporte/dashboard al conectar (una sola vez)
  useEffect(() => {
    if (autoReportDone.current) return
    if (connection.status === 'connected' && mainTab === 'dashboard' && reportRows.length === 0 && !reportLoading) {
      autoReportDone.current = true
      generateMonthlyReportRef.current(undefined, undefined, { auto: true })
    }
  }, [connection.status, mainTab, reportRows.length, reportLoading])

  // Reload attendance on filter change
  useEffect(() => {
    if (connection.status === 'connected' && activeTab === 'attendance') {
      loadAttendance(1)
    }
  }, [dateFrom, dateTo, selectedEmployeeCode, selectedBranch, activeTab, loadAttendance])

  const handleModeChange = (mode: ConnectionMode) => {
    setConnectionMode(mode)
    setConnectionModeState(mode)
    setConnection({ status: 'idle' })
    toast.info(`Modo cambiado a: ${mode}`)
  }

  const getEmployeeName = (code: string | number) => {
    const emp = employees.find(e => e.code === String(code))
    return emp ? `${emp.name} ${emp.lastName}` : String(code)
  }


  const generateMonthlyReport = async (overrideMonth?: string, overrideYear?: string, opts?: { auto?: boolean }) => {
    setReportLoading(true)
    try {
      const year = Number(overrideYear || reportYear)
      const month = Number(overrideMonth || reportMonth)
      const monthStart = new Date(year, month - 1, 1)
      const monthEnd = new Date(year, month, 0)
      const fetchStart = new Date(year, month - 1, 0)
      const fetchEnd = new Date(year, month, 1)
      const startStr = fetchStart.toISOString().slice(0,10)
      const endStr = fetchEnd.toISOString().slice(0,10)

      let page = 1
      let totalPages = 1
      const all: WorkeraAttendanceRecord[] = []
      while (page <= totalPages && page <= 25) {
        const res = await workeraApi.getAttendance({ start: startStr, end: endStr, page })
        const data = Array.isArray(res?.data) ? res.data : []
        all.push(...data)
        totalPages = Number(res?.totalPages || 1)
        page++
      }

      const [expH, expM] = expectedEntryTime.split(':').map(Number)
      const expectedMinutes = (expH||0)*60 + (expM||0)
      const shiftMs = Math.max(1, Number(shiftHours||12)) * 60 * 60 * 1000
      const tol = Math.max(0, Number(toleranceMinutes||0))

      const byWorker = new Map<string, any>()
      for (const rec of all) {
        const code = String(rec.employee?.code || 'SIN-CODIGO')
        const name = `${rec.employee?.name || ''} ${rec.employee?.lastName || ''}`.trim() || code
        if (!byWorker.has(code)) byWorker.set(code, { code, name, marks: [] })
        const dt = new Date(rec.attendanceDate)
        if (!isNaN(dt.getTime())) byWorker.get(code).marks.push({ ...rec, _dt: dt })
      }

      // incluir trabajadores del horario configurado aunque no tengan marcaciones en el mes
      const activeEmployees = (employees || []).filter((e:any)=> String(e.employeeStatus||'').toUpperCase().startsWith('ACT'))
      for (const schedName of Object.keys(schedules || {})) {
        const schedObj = { [schedName]: (schedules as any)[schedName] }
        const exists = Array.from(byWorker.values()).some((w:any) => {
          const wn = normalizeName(w.name || '')
          return wn === normalizeName(schedName) || !!findScheduleForWorker(w.name || '', schedObj)
        })
        if (exists) continue
        // si ya se cargaron empleados de Workera, incluir solo horarios de trabajadores activos
        if (activeEmployees.length > 0) {
          const matchedActive = activeEmployees.some((e:any)=> !!findScheduleForWorker(`${e.name||''} ${e.lastName||''}`, schedObj))
          if (!matchedActive) continue
        }
        byWorker.set('SCHED_' + normalizeName(schedName).replace(/\s+/g,'_'), { code: '-', name: schedName, marks: [] })
      }

      const inMonth = (d: Date) => d.getFullYear()===year && (d.getMonth()+1)===month
      const isWorkDay = (shiftStart: Date) => {
        if (!cycleStartDate) return true
        const base = new Date(cycleStartDate + 'T00:00:00')
        if (isNaN(base.getTime())) return true
        const dayMs = 24*60*60*1000
        const diffDays = Math.floor((new Date(shiftStart.getFullYear(),shiftStart.getMonth(),shiftStart.getDate()).getTime() - new Date(base.getFullYear(),base.getMonth(),base.getDate()).getTime())/dayMs)
        const cycle = Math.max(1, Number(workDaysCycle||0) + Number(restDaysCycle||0))
        const pos = ((diffDays % cycle) + cycle) % cycle
        return pos < Number(workDaysCycle||0)
      }

      // turnos esperados por ciclo 4x4 (solo cuando se define ciclo)
      const cycleWindows: Date[] = []
      for (let day = 1; day <= monthEnd.getDate(); day++) {
        const sdt = new Date(year, month-1, day, Math.floor(expectedMinutes/60), expectedMinutes%60, 0, 0)
        if (isWorkDay(sdt)) cycleWindows.push(sdt)
      }

      const rows: any[] = []
      for (const w of byWorker.values()) {
        const marks = w.marks.slice().sort((a:any,b:any)=>a._dt.getTime()-b._dt.getTime())
        const used = new Set<number>()
        const dayRows: any[] = []
        const schedMatch = findScheduleForWorker(w.name, schedules)

        let effectiveWindows: Date[] = []
        if (schedMatch && !cycleStartDate) {
          // usar horario Excel: todos los días del mes
          for (let day = 1; day <= monthEnd.getDate(); day++) {
            effectiveWindows.push(new Date(year, month-1, day, 0, 0, 0, 0))
          }
        } else if (!cycleStartDate) {
          const map = new Map<string, Date>()
          for (const m of marks) {
            const dt = m._dt as Date
            let shiftDay = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), Math.floor(expectedMinutes/60), expectedMinutes%60, 0, 0)
            if (expectedMinutes > 12*60) {
              const mins = dt.getHours()*60 + dt.getMinutes()
              if (mins < 12*60) {
                shiftDay = new Date(shiftDay.getTime() - 24*60*60*1000)
              }
            }
            const key = shiftDay.toISOString().slice(0,10)
            if (!map.has(key)) map.set(key, shiftDay)
          }
          effectiveWindows = Array.from(map.values()).sort((a,b)=>a.getTime()-b.getTime())
        } else {
          effectiveWindows = cycleWindows
        }

        for (const shiftStart of effectiveWindows) {
          let shiftStartAdj = shiftStart
          let shiftEndAdj = new Date(shiftStart.getTime() + shiftMs)
          const hasConfiguredSchedule = !!(cycleStartDate || schedMatch)
          let scheduleLabel = hasConfiguredSchedule ? `${expectedEntryTime} → ${String(shiftEndAdj.getHours()).padStart(2,'0')}:${String(shiftEndAdj.getMinutes()).padStart(2,'0')}` : '-'
          let isFreeDay = false

          if (schedMatch && !cycleStartDate) {
            const dayName = DAY_NAME_ES[shiftStart.getDay()]
            const workerActiveTurno = (activeTurnos as any)[(schedMatch as any)?.key || w.name] || selectedTurno
            const picked = pickTurnoForDate((schedMatch as any).sched, shiftStart, workerActiveTurno)
            const turnoMap = picked.turnoMap as any
            const rangeRaw = (turnoMap as any)[dayName] || ''
            const turnoLabel = picked.turnoKey ? ` [${picked.turnoKey}]` : ''
            const range = parseScheduleRange(rangeRaw)
            if (!range || /libre/i.test(rangeRaw)) {
              isFreeDay = true
              scheduleLabel = (rangeRaw || 'Libre') + turnoLabel
            } else {
              const [sh,sm]=range.start.split(':').map(Number); const [eh,em]=range.end.split(':').map(Number)
              shiftStartAdj = new Date(shiftStart.getFullYear(), shiftStart.getMonth(), shiftStart.getDate(), sh||0, sm||0, 0, 0)
              shiftEndAdj = new Date(shiftStart.getFullYear(), shiftStart.getMonth(), shiftStart.getDate(), eh||0, em||0, 0, 0)
              if (shiftEndAdj <= shiftStartAdj) shiftEndAdj = new Date(shiftEndAdj.getTime() + 24*60*60*1000)
              scheduleLabel = `${range.start} → ${range.end}${turnoLabel}`
            }
          }

          if (isFreeDay) {
            // si hay marcas en un día libre, igual las mostramos agrupadas
            const windowStart = new Date(shiftStartAdj.getTime() - 2*60*60*1000)
            const windowEnd = new Date(shiftStartAdj.getTime() + 20*60*60*1000)
            const inWindow = marks.filter((m:any, idx:number) => !used.has(idx) && m._dt >= windowStart && m._dt <= windowEnd)
            inWindow.forEach((m:any)=>{ const idx = marks.indexOf(m); if(idx>=0) used.add(idx) })
            if (inWindow.length > 0) {
              const sortedMarks = inWindow.slice().sort((a:any,b:any)=>a._dt.getTime()-b._dt.getTime())
              const markTimes = sortedMarks.map((m:any)=> (m._dt as Date).toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'}))
              const [m1,m2,m3,m4] = [markTimes[0]||'-',markTimes[1]||'-',markTimes[2]||'-',markTimes[3]||'-']
              const last = sortedMarks[sortedMarks.length-1]._dt as Date
              dayRows.push({ day: shiftStartAdj.toISOString().slice(0,10), shiftLabel: formatDayLabel(shiftStartAdj), entry: m1, exit: m4 !== '-' ? m4 : (markTimes.length>1 ? last.toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'}) : '-'), m1,m2,m3,m4, allMarks: markTimes.join(' | '), lateMinutes:0, status:'green', label:'Marca en día libre', marks: sortedMarks.length, schedule: scheduleLabel })
            }
            continue
          }

          const windowStart = new Date(shiftStartAdj.getTime() - 2*60*60*1000)
          const windowEnd = new Date(shiftEndAdj.getTime() + 4*60*60*1000)
          const inWindow = marks.filter((m:any, idx:number) => !used.has(idx) && m._dt >= windowStart && m._dt <= windowEnd)
          inWindow.forEach((m:any)=>{ const idx = marks.indexOf(m); if(idx>=0) used.add(idx) })

          const shiftLabelDay = formatDayLabel(shiftStartAdj)
          if (inWindow.length === 0) {
            // si no hay ciclo y no hay horario excel, no inventar inasistencia
            if (!cycleStartDate && !schedMatch) continue
            dayRows.push({ day: shiftStartAdj.toISOString().slice(0,10), shiftLabel: shiftLabelDay, entry: '-', exit: '-', m1:'-',m2:'-',m3:'-',m4:'-', allMarks:'-', lateMinutes: 0, status: 'red', label: 'Inasistencia', marks: 0, schedule: scheduleLabel })
            continue
          }

          const sortedMarks = inWindow.slice().sort((a:any,b:any)=>a._dt.getTime()-b._dt.getTime())
          const first = sortedMarks[0]._dt as Date
          const last = sortedMarks[sortedMarks.length-1]._dt as Date
          const markTimes = sortedMarks.map((m:any)=> (m._dt as Date).toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'}))
          const m1 = markTimes[0] || '-'
          const m2 = markTimes[1] || '-'
          const m3 = markTimes[2] || '-'
          const m4 = markTimes[3] || '-'
          const diffMin = Math.round((first.getTime() - shiftStartAdj.getTime())/60000)
          let lateMinutes = Math.max(0, diffMin)
          let status: 'green'|'yellow'|'red' = 'green'
          let label = 'En horario'
          const hasAbsenceType = sortedMarks.some((m:any)=> Number(m.attendanceType)===3)
          if (!hasConfiguredSchedule) { status='green'; label='Registrado (sin horario)'; lateMinutes=0 }
          else if (hasAbsenceType) { status='red'; label='Inasistencia' }
          else if (diffMin > tol) { status='yellow'; label='Atraso' }
          else { status='green'; label='En horario' }

          dayRows.push({
            day: shiftStartAdj.toISOString().slice(0,10),
            shiftLabel: shiftLabelDay,
            entry: m1,
            exit: m4 !== '-' ? m4 : (markTimes.length>1 ? last.toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'}) : '-'),
            m1, m2, m3, m4,
            allMarks: markTimes.join(' | '),
            lateMinutes,
            status,
            label,
            marks: sortedMarks.length,
            schedule: scheduleLabel,
          })
        }

        const leftovers = marks.filter((_:any,idx:number)=>!used.has(idx)).filter((m:any)=> inMonth(m._dt))
        const leftoverByDay = new Map<string, any[]>()
        for (const m of leftovers) {
          const dt = m._dt as Date
          const key = dt.toISOString().slice(0,10)
          if(!leftoverByDay.has(key)) leftoverByDay.set(key, [])
          leftoverByDay.get(key)!.push(m)
        }
        for (const [day, ms] of Array.from(leftoverByDay.entries()).sort((a,b)=>a[0].localeCompare(b[0]))) {
          const sorted = ms.slice().sort((a:any,b:any)=>a._dt.getTime()-b._dt.getTime())
          const markTimes = sorted.map((m:any)=> (m._dt as Date).toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'}))
          const [m1,m2,m3,m4] = [markTimes[0]||'-',markTimes[1]||'-',markTimes[2]||'-',markTimes[3]||'-']
          const last = sorted[sorted.length-1]._dt as Date
          dayRows.push({ day, shiftLabel: formatDayLabel(new Date(day+'T00:00:00')), entry: m1, exit: m4 !== '-' ? m4 : (markTimes.length>1 ? last.toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'}) : '-'), m1,m2,m3,m4, allMarks: markTimes.join(' | '), lateMinutes: 0, status: 'green', label: 'Marca (fuera de turno configurado)', marks: sorted.length, schedule: '-' })
        }

        const filtered = dayRows.filter(r => { const d = new Date(r.day + 'T00:00:00'); return inMonth(d) || r.label === 'Marca (fuera de turno configurado)' })
        filtered.sort((a,b)=>a.day.localeCompare(b.day))

        const onTime = filtered.filter(d=>d.status==='green' && d.label==='En horario').length
        const late = filtered.filter(d=>d.status==='yellow').length
        const absent = filtered.filter(d=>d.status==='red').length
        const lateMinutesTotal = filtered.filter(d=>d.status==='yellow').reduce((acc:number,d:any)=>acc+(d.lateMinutes||0),0)
        rows.push({ code: w.code, name: w.name, onTime, late, absent, lateMinutesTotal, totalDays: filtered.filter(d=>d.label!=='Marca (fuera de turno configurado)').length, days: filtered })
      }

      rows.sort((a,b)=>a.name.localeCompare(b.name,'es'))
      setReportRows(rows)
      const shouldFallback = !!opts?.auto && all.length === 0 && !overrideMonth && !overrideYear
      if (shouldFallback) {
        // intentar meses anteriores automáticamente (solo en carga automática)
        const candidates: Array<[string,string]> = []
        for (let i=1; i<=6; i++) {
          const prev = new Date(year, month - 1 - i, 1)
          candidates.push([String(prev.getMonth()+1).padStart(2,'0'), String(prev.getFullYear())])
        }
        for (const [pm,py] of candidates.slice(0,2)) {
          toast.info(`Sin datos en ${String(month).padStart(2,'0')}/${year}. Buscando ${pm}/${py}...`)
          setReportMonth(pm); setReportYear(py)
          const mNum = Number(pm); const yNum = Number(py)
          const fStart = new Date(yNum, mNum - 1, 0)
          const fEnd = new Date(yNum, mNum, 1)
          let p2=1,tp2=1; const all2: any[]=[]
          while(p2<=tp2 && p2<=10){ const res2 = await workeraApi.getAttendance({ start: fStart.toISOString().slice(0,10), end: fEnd.toISOString().slice(0,10), page: p2 }); const d2 = Array.isArray(res2?.data)?res2.data:[]; all2.push(...d2); tp2=Number(res2?.totalPages||1); p2++; }
          if(all2.length>0){ await generateMonthlyReport(pm, py, { auto: true }); return }
        }
        toast.info('No se encontraron marcaciones en los últimos meses. Cambia el mes/año manualmente.')
      } else {
        toast.success(`Reporte generado: ${rows.length} trabajadores, ${all.length} marcaciones (${String(month).padStart(2,'0')}/${year})`)
      }
    } catch (err:any) {
      console.error(err)
      toast.error(`Error reporte mensual: ${err.message || err}`)
    } finally {
      setReportLoading(false)
    }
  }

  const syncToAnalisis = async () => {
    setReportLoading(true)
    try {
      const startStr = dateFrom
      const endStr = dateTo
      let page = 1
      let totalPages = 1
      const all: WorkeraAttendanceRecord[] = []
      while (page <= totalPages && page <= 80) {
        const res = await workeraApi.getAttendance({ start: startStr, end: endStr, page })
        const data = Array.isArray(res?.data) ? res.data : []
        all.push(...data)
        totalPages = Number(res?.totalPages || 1)
        page++
      }
      if (all.length === 0) { toast.error('No hay marcaciones Workera en el rango seleccionado'); return }
      const registros = all.map((r:any) => ({
        attendanceDate: r.attendanceDate,
        nombre: ((r.employee?.name||'') + ' ' + (r.employee?.lastName||'')).trim(),
        rut: r.employee?.identification || null,
        departamento: r.employee?.branchOffice?.name || null,
        employee: r.employee,
      }))
      const resp = await fetch('/api/asistencia/sync-workera', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registros, fechaDesde: startStr, fechaHasta: endStr }),
      })
      const data = await resp.json()
      if (!resp.ok) throw new Error(data?.error || 'Error al sincronizar')
      toast.success(data.message || 'Sincronizado a Análisis/Aprobaciones')
    } catch (err:any) {
      console.error(err)
      toast.error(err.message || 'Error al sincronizar Workera')
    } finally {
      setReportLoading(false)
    }
  }

  const exportMonthlyReport = async () => {
    const rowsToExport = reportWorkerFilter === 'all' ? reportRows : reportRows.filter((r:any)=> (r.code||r.name) === reportWorkerFilter)
    if (rowsToExport.length === 0) { toast.error('Primero genera el reporte'); return }
    const { default: jsPDF } = await import('jspdf')
    const { default: autoTable } = await import('jspdf-autotable')
    const doc = new jsPDF({ unit:'mm', format:'a4' })
    doc.setFillColor(15,32,68)
    doc.rect(0,0,210,28,'F')
    doc.setTextColor(255,255,255)
    doc.setFontSize(14)
    doc.text('REPORTE MENSUAL ASISTENCIA WORKERA', 14, 14)
    doc.setFontSize(9)
    doc.text(`Periodo: ${reportMonth}/${reportYear} | Entrada ref: ${expectedEntryTime} | Tolerancia: ${toleranceMinutes} min | Turno: ${selectedTurno}`, 14, 20)
    doc.text(`Generado: ${new Date().toLocaleString('es-CL')}`, 14, 26)
    doc.setTextColor(0,0,0)

    let y = 36
    for (const r of rowsToExport) {
      if (y > 250) { doc.addPage(); y = 20 }
      doc.setFontSize(10)
      doc.text(`${r.name} (${r.code})`, 14, y)
      y += 2
      autoTable(doc, {
        startY: y,
        head: [['Día (turno)','Horario','Marca 1','Marca 2','Marca 3','Marca 4','Min atraso','Estado']],
        body: r.days.map((d:any)=>[d.shiftLabel || d.day, d.schedule || '-', d.m1||d.entry||'-', d.m2||'-', d.m3||'-', d.m4||d.exit||'-', String(d.lateMinutes||0), d.label]),
        styles:{fontSize:6.5, cellPadding:1.2},
        headStyles:{fillColor:[51,65,85]},
        didParseCell: function(data:any){
          if(data.section==='body' && data.column.index===7){
            const v = String(data.cell.raw||'')
            if(v.includes('horario')){ data.cell.styles.textColor=[22,101,52]; data.cell.styles.fontStyle='bold' }
            if(v.includes('Atraso')){ data.cell.styles.textColor=[180,83,9]; data.cell.styles.fontStyle='bold' }
            if(v.includes('Inasistencia')){ data.cell.styles.textColor=[185,28,28]; data.cell.styles.fontStyle='bold' }
          }
        }
      })
      y = (doc as any).lastAutoTable?.finalY + 6 || y + 10
    }

    const blob = doc.output('blob')
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `reporte-asistencia-workera-${reportYear}-${reportMonth}.pdf`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }


  generateMonthlyReportRef.current = generateMonthlyReport

  // ============================================
  // Render
  // ============================================
  const flatDays = reportRows.flatMap((r:any)=> (r.days||[]).map((d:any)=> ({...d, worker:r.name, code:r.code})))
  const totalAtrasos = flatDays.filter((d:any)=>d.status==='yellow').length
  const totalAusencias = flatDays.filter((d:any)=>d.status==='red').length
  const totalEnHorario = flatDays.filter((d:any)=>d.status==='green' && d.label==='En horario').length
  const totalMarcaciones = flatDays.reduce((a:number,d:any)=>a + (Number(d.marks)||0), 0)
  const filteredReportRows = (reportWorkerFilter==='all' ? reportRows : reportRows.filter((r:any)=> (r.code||r.name)===reportWorkerFilter))
    .map((r:any) => {
      const days = (r.days||[]).filter((d:any)=> reportStatusFilter==='all' ? true : reportStatusFilter==='atraso' ? d.status==='yellow' : reportStatusFilter==='ausencia' ? d.status==='red' : (d.status==='green' && d.label==='En horario'))
      return { ...r, days }
    })
    .filter((r:any)=> reportStatusFilter==='all' ? true : r.days.length>0)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 border-b pb-2">
        {[
          { id: 'dashboard', label: 'Dashboard', icon: <BarChart3 className="h-4 w-4" /> },
          { id: 'empleados', label: 'Empleados', icon: <Users className="h-4 w-4" /> },
          { id: 'config', label: 'Configuración de horarios y turnos', icon: <Calendar className="h-4 w-4" /> },
          { id: 'conexion', label: 'Estado de la conexión Workera', icon: <Wifi className="h-4 w-4" /> },
        ].map(t => (
          <button key={t.id} onClick={() => setMainTab(t.id as any)}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm border ${mainTab===t.id ? 'bg-[#0f2044] text-white border-[#0f2044]' : 'bg-white text-[#0f2044] border-gray-200 hover:bg-slate-50'}`}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {mainTab === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              {label:'Trabajadores', value: reportRows.length, color:'text-[#0f2044]', key:'all' as const},
              {label:'Atrasos', value: totalAtrasos, color:'text-amber-600', key:'atraso' as const},
              {label:'Ausencias', value: totalAusencias, color:'text-red-600', key:'ausencia' as const},
              {label:'En horario', value: totalEnHorario, color:'text-green-600', key:'en_horario' as const},
              {label:'Marcaciones', value: totalMarcaciones, color:'text-blue-600', key:'marks' as const},
            ].map((c:any)=> (
              <button key={c.label} onClick={()=>{ if(c.key==='marks') return; setReportStatusFilter(reportStatusFilter===c.key?'all':c.key); if(c.key==='all') setReportWorkerFilter('all') }}
                className={`text-left rounded-lg border p-3 transition hover:shadow-sm ${reportStatusFilter===c.key ? 'ring-2 ring-[#0f2044] bg-slate-50' : 'bg-white'}`}>
                <div className={`text-2xl font-bold ${c.color}`}>{c.value}</div>
                <div className="text-xs text-gray-500">{c.label}</div>
              </button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">Resumen del mes seleccionado (fuente Workera). Haz clic en una tarjeta para filtrar.</p>

          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <CardTitle className="text-base">Reporte mensual (atrasos / inasistencias)</CardTitle>
                  <p className="text-xs text-muted-foreground">Separado por trabajador y día. Usa el horario configurado (Turno 1/2, Normal/Escolar). 4 marcas reales. Tolerancia {toleranceMinutes} min.</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={exportMonthlyReport} disabled={reportRows.length===0}>Exportar PDF</Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-end gap-2">
                <div><label className="text-xs text-muted-foreground mb-1 block">Mes</label>
                  <Select value={reportMonth} onValueChange={setReportMonth}><SelectTrigger className="h-8 w-28"><SelectValue /></SelectTrigger>
                    <SelectContent>{['01','02','03','04','05','06','07','08','09','10','11','12'].map(m=><SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent></Select>
                </div>
                <div><label className="text-xs text-muted-foreground mb-1 block">Año</label>
                  <Input type="number" value={reportYear} onChange={e=>setReportYear(e.target.value)} className="h-8 w-24" />
                </div>
                <div><label className="text-xs text-muted-foreground mb-1 block">Entrada ref. (solo sin horario)</label>
                  <Input type="time" value={expectedEntryTime} onChange={e=>setExpectedEntryTime(e.target.value)} className="h-8 w-28" />
                </div>
                <div><label className="text-xs text-muted-foreground mb-1 block">Tolerancia (min)</label>
                  <Input type="number" min={0} max={120} value={toleranceMinutes} onChange={e=>setToleranceMinutes(Number(e.target.value||0))} className="h-8 w-24" />
                </div>
                <div><label className="text-xs text-muted-foreground mb-1 block">Horas turno</label>
                  <Input type="number" min={1} max={24} value={shiftHours} onChange={e=>setShiftHours(Number(e.target.value||12))} className="h-8 w-20" />
                </div>
                <div><label className="text-xs text-muted-foreground mb-1 block">Ciclo trabajo</label>
                  <Input type="number" min={1} max={31} value={workDaysCycle} onChange={e=>setWorkDaysCycle(Number(e.target.value||4))} className="h-8 w-20" />
                </div>
                <div><label className="text-xs text-muted-foreground mb-1 block">Ciclo descanso</label>
                  <Input type="number" min={0} max={31} value={restDaysCycle} onChange={e=>setRestDaysCycle(Number(e.target.value||4))} className="h-8 w-20" />
                </div>
                <div><label className="text-xs text-muted-foreground mb-1 block">Inicio ciclo 4x4</label>
                  <Input type="date" value={cycleStartDate} onChange={e=>setCycleStartDate(e.target.value)} className="h-8 w-36" />
                </div>
                <div><label className="text-xs text-muted-foreground mb-1 block">Turno (horario)</label>
                  <Select value={selectedTurno} onValueChange={setSelectedTurno}><SelectTrigger className="h-8 w-40"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Auto">Auto (semana alterna)</SelectItem>
                      <SelectItem value="Turno 1">Turno 1</SelectItem>
                      <SelectItem value="Turno 2">Turno 2</SelectItem>
                      <SelectItem value="Normal">Normal</SelectItem>
                      <SelectItem value="Escolar">Escolar</SelectItem>
                    </SelectContent></Select>
                </div>
                <div className="min-w-[220px]"><label className="text-xs text-muted-foreground mb-1 block">Trabajador</label>
                  <Select value={reportWorkerFilter} onValueChange={setReportWorkerFilter}><SelectTrigger className="h-8"><SelectValue placeholder="Todos" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos los trabajadores</SelectItem>
                      {reportRows.map((r:any)=> (<SelectItem key={r.code || r.name} value={r.code || r.name}>{r.name}</SelectItem>))}
                    </SelectContent></Select>
                </div>
                <Button size="sm" onClick={() => generateMonthlyReport()} disabled={reportLoading || connection.status !== 'connected'}>
                  {reportLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <BarChart3 className="h-3 w-3" />}
                  <span className="ml-1">Generar reporte</span>
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">Semáforo: <span className="text-green-700 font-medium">Verde</span> en horario (dentro de tolerancia). <span className="text-amber-700 font-medium">Amarillo</span> atraso. <span className="text-red-700 font-medium">Rojo</span> inasistencia. El horario y turno de cada trabajador se toman de <b>Configuración de horarios y turnos</b>; los días “Libre” no generan inasistencia. Para guardias 4x4 sin horario fijo, define Hora entrada/Horas turno/Ciclo + Inicio ciclo.</p>

              {filteredReportRows.length > 0 ? (
                <div className="space-y-4">
                  {filteredReportRows.map((r:any) => (
                    <div key={r.code} className="border rounded-lg">
                      <div className="p-3 bg-slate-50 flex items-center justify-between gap-2 flex-wrap">
                        <div>
                          <p className="font-medium text-sm">{r.name} <span className="text-xs text-muted-foreground">({r.code})</span></p>
                          <p className="text-xs text-muted-foreground">Días: {r.totalDays} | En horario: {r.onTime} | Atrasos: {r.late} | Min. atraso: {r.lateMinutesTotal} | Inasistencias: {r.absent}</p>
                        </div>
                      </div>
                      <div className="overflow-x-auto">
                        <Table>
                          <TableHeader><TableRow>
                            <TableHead className="text-xs">Día (turno)</TableHead>
                            <TableHead className="text-xs">Horario</TableHead>
                            <TableHead className="text-xs">Marca 1</TableHead>
                            <TableHead className="text-xs">Marca 2</TableHead>
                            <TableHead className="text-xs">Marca 3</TableHead>
                            <TableHead className="text-xs">Marca 4</TableHead>
                            <TableHead className="text-xs">Min. atraso</TableHead>
                            <TableHead className="text-xs">Estado</TableHead>
                          </TableRow></TableHeader>
                          <TableBody>
                            {(r.days||[]).map((d:any, idx:number) => (
                              <TableRow key={r.code + '-' + d.day + '-' + idx} className="text-xs">
                                <TableCell>{d.shiftLabel || d.day}</TableCell>
                                <TableCell>{d.schedule || '-'}</TableCell>
                                <TableCell className="font-mono">{d.m1 || d.entry || '-'}</TableCell>
                                <TableCell className="font-mono">{d.m2 || '-'}</TableCell>
                                <TableCell className="font-mono">{d.m3 || '-'}</TableCell>
                                <TableCell className="font-mono">{d.m4 || d.exit || '-'}</TableCell>
                                <TableCell>{d.lateMinutes || 0}</TableCell>
                                <TableCell><span className={d.status==='green' ? 'text-green-700 font-semibold' : d.status==='yellow' ? 'text-amber-700 font-semibold' : 'text-red-700 font-semibold'}>● {d.label}</span></TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Genera el reporte para ver el resumen del mes (se genera automático al conectar).</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {mainTab === 'empleados' && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center justify-between text-base">
              <span className="flex items-center gap-2"><Users className="h-4 w-4" />Empleados Workera (activos)</span>
              <Button size="sm" variant="outline" onClick={() => loadEmployees(-1)} disabled={employeesLoading || connection.status !== 'connected'}>
                <RefreshCw className={`h-3 w-3 mr-1 ${employeesLoading ? 'animate-spin' : ''}`} /> Actualizar
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex gap-2 flex-wrap">
              <Input placeholder="Buscar por nombre o código..." value={employeesSearch} onChange={(e) => setEmployeesSearch(e.target.value)} className="max-w-xs h-8 text-sm" onKeyDown={(e) => e.key === 'Enter' && loadEmployees(1)} />
              <Select value={empStatusFilter} onValueChange={(v) => { setEmpStatusFilter(v); setEmpPage(1) }}>
                <SelectTrigger className="w-32 h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Activos</SelectItem>
                  <SelectItem value="inactive">Inactivos</SelectItem>
                  <SelectItem value="all">Todos</SelectItem>
                </SelectContent>
              </Select>
              <Button size="sm" variant="secondary" onClick={() => loadEmployees(-1)} disabled={employeesLoading}>Buscar</Button>
            </div>
            <div className="rounded-md border overflow-x-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead className="text-xs">Código</TableHead><TableHead className="text-xs">Nombre</TableHead><TableHead className="text-xs">Identificación</TableHead><TableHead className="text-xs">Sucursal</TableHead><TableHead className="text-xs">Cargo</TableHead><TableHead className="text-xs">Estado</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {employeesLoading ? (
                    <TableRow><TableCell colSpan={6} className="text-center py-8"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></TableCell></TableRow>
                  ) : employees.length === 0 ? (
                    <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground text-sm">Sin empleados. Conecta con Workera y carga.</TableCell></TableRow>
                  ) : employees.filter((emp:any)=>{ if(empStatusFilter==='all') return true; const st=String(emp.employeeStatus||'').toUpperCase(); const isActive=st.startsWith('ACT'); return empStatusFilter==='active' ? isActive : !isActive; }).map((emp) => (
                    <TableRow key={emp.code} className="text-xs">
                      <TableCell className="font-mono">{emp.code}</TableCell>
                      <TableCell className="font-medium">{emp.name} {emp.lastName}</TableCell>
                      <TableCell>{emp.identification || '-'}</TableCell>
                      <TableCell>{emp.branchOfficeName || '-'}</TableCell>
                      <TableCell>{emp.positionName || emp.departmentName || '-'}</TableCell>
                      <TableCell><Badge variant={String(emp.employeeStatus||'').toUpperCase().startsWith('ACT') ? 'default' : 'secondary'} className="text-[10px]">{String(emp.employeeStatus||'').toUpperCase().startsWith('ACT') ? 'Activo' : (String(emp.employeeStatus||'').toUpperCase().startsWith('FINIQ') ? 'Finiquitado' : (emp.employeeStatus || 'Sin estado'))}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {empTotalPages > 1 && (
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Página {empPage} de {empTotalPages} ({empTotal} total)</span>
                <div className="flex gap-1">
                  <Button size="sm" variant="outline" disabled={empPage <= 1} onClick={() => loadEmployees(empPage - 1)} className="h-7 px-2"><ChevronLeft className="h-3 w-3" /></Button>
                  <Button size="sm" variant="outline" disabled={empPage >= empTotalPages} onClick={() => loadEmployees(empPage + 1)} className="h-7 px-2"><ChevronRight className="h-3 w-3" /></Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {mainTab === 'config' && (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <CardTitle className="text-base">Configuración de horarios y turnos</CardTitle>
                <p className="text-xs text-muted-foreground">Editable. Selecciona el turno activo por trabajador o deja Auto (semana alterna). Puedes crear trabajadores y turnos nuevos.</p>
              </div>
              <Button size="sm" variant="outline" onClick={()=>{ saveSchedules(schedules); saveActiveTurnos(activeTurnos); toast.success('Configuración guardada') }}>Guardar configuración</Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2 items-end border rounded p-3 bg-slate-50">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Nuevo trabajador</label>
                <Input value={newWorkerName} onChange={e=>setNewWorkerName(e.target.value)} placeholder="Nombre trabajador" className="h-8 w-56" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Turno inicial</label>
                <Select value={newTurnoName} onValueChange={setNewTurnoName}><SelectTrigger className="h-8 w-36"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="Turno 1">Turno 1</SelectItem><SelectItem value="Turno 2">Turno 2</SelectItem><SelectItem value="Normal">Normal</SelectItem><SelectItem value="Escolar">Escolar</SelectItem></SelectContent>
                </Select>
              </div>
              <Button size="sm" onClick={()=>{
                const name = newWorkerName.trim(); if(!name) return toast.error('Ingresa nombre');
                if((schedules as any)[name]) return toast.error('Ya existe');
                const baseDays = {Lunes:'08:00 a 17:00',Martes:'08:00 a 17:00','Miércoles':'08:00 a 17:00',Jueves:'08:00 a 17:00',Viernes:'08:00 a 17:00','Sábado':'Libre'};
                const next = { ...schedules, [name]: { [newTurnoName]: baseDays } } as any;
                setSchedules(next); saveSchedules(next); setNewWorkerName(''); toast.success('Trabajador agregado');
              }}>Agregar trabajador</Button>
              <Button size="sm" variant="secondary" onClick={()=>{
                // agregar trabajadores de Workera que no estén en horarios
                const missing = employees.filter(emp=>{ const name = ((emp.name||'')+' '+(emp.lastName||'')).trim(); const st=String((emp as any).employeeStatus||'').toUpperCase(); const isActive=st.startsWith('ACT'); return isActive && name && !findScheduleForWorker(name, schedules); });
                if(missing.length===0) return toast.info('No hay trabajadores nuevos de Workera para agregar');
                const next:any = { ...schedules };
                for(const emp of missing){ const name=((emp.name||'')+' '+(emp.lastName||'')).trim(); next[name] = { 'Turno 1': {Lunes:'08:00 a 17:00',Martes:'08:00 a 17:00','Miércoles':'08:00 a 17:00',Jueves:'08:00 a 17:00',Viernes:'08:00 a 17:00','Sábado':'Libre'} }; }
                setSchedules(next); saveSchedules(next); toast.success(`Agregados ${missing.length} trabajadores desde Workera (revisa sus horarios)`);
              }} disabled={connection.status!=='connected' || employees.length===0}>Agregar desde Workera</Button>
            </div>

            <div className="space-y-3">
              {Object.entries(schedules).map(([name, turnos]: any) => (
                <div key={name} className="border rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm">{name}</span>
                      <Badge variant="outline" className="text-[10px]">{/guardia/i.test(name) ? 'Guardia' : 'Trabajador normal'}</Badge>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <label className="text-xs text-muted-foreground">Turno activo</label>
                      <select className="h-8 border rounded px-2 text-xs" value={activeTurnos[name] || 'Auto'} onChange={e=>{ const next={...activeTurnos,[name]:e.target.value}; setActiveTurnos(next); saveActiveTurnos(next); }}>
                        <option value="Auto">Auto (semana alterna)</option>
                        {Object.keys(turnos||{}).map(t=> <option key={t} value={t}>{t}</option>)}
                      </select>
                      <Button size="sm" variant="outline" className="h-8 text-xs" onClick={()=>{
                        const tname = prompt('Nombre del nuevo turno (ej: Turno 1, Turno 2, Normal, Noche A):','Turno 2'); if(!tname) return;
                        const next:any = { ...schedules, [name]: { ...(turnos||{}), [tname]: {Lunes:'08:00 a 17:00',Martes:'08:00 a 17:00','Miércoles':'08:00 a 17:00',Jueves:'08:00 a 17:00',Viernes:'08:00 a 17:00','Sábado':'Libre'} } };
                        setSchedules(next); saveSchedules(next);
                      }}>+ Turno</Button>
                      <Button size="sm" variant="ghost" className="h-8 text-xs text-red-600" onClick={()=>{
                        if(!confirm('¿Eliminar trabajador de la configuración?')) return;
                        const next:any = { ...schedules }; delete next[name]; setSchedules(next); saveSchedules(next);
                        const at:any = { ...activeTurnos }; delete at[name]; setActiveTurnos(at); saveActiveTurnos(at);
                      }}>Eliminar</Button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {Object.entries(turnos||{}).map(([turnoName, days]: any) => (
                      <div key={turnoName} className="border rounded p-2 bg-white">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-semibold">{turnoName}</span>
                          <Button size="sm" variant="ghost" className="h-6 text-[11px] text-red-600" onClick={()=>{
                            const next:any = { ...schedules, [name]: { ...(turnos||{}) } }; delete next[name][turnoName]; setSchedules(next); saveSchedules(next);
                          }}>Quitar turno</Button>
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
                          {['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'].map((day) => (
                            <div key={day}>
                              <label className="text-[10px] text-muted-foreground block mb-1">{day}</label>
                              <Input className="h-7 text-[11px]" value={(days||{})[day] || ''} placeholder="08:00 a 17:00 / Libre"
                                onChange={(e)=>{
                                  const next:any = { ...schedules, [name]: { ...(turnos||{}), [turnoName]: { ...(days||{}), [day]: e.target.value } } };
                                  setSchedules(next);
                                }}
                                onBlur={()=> saveSchedules(schedules)}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3 rounded bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <p className="font-medium mb-1">Notas</p>
              <p>Auto (semana alterna): semana ISO impar = Turno 1, semana ISO par = Turno 2. Si tu calendario real es inverso, fija el turno activo manualmente.</p>
              <p className="mt-1">Guardias 4x4 (Día A/B 07:00-19:00, Noche A/B 19:00-07:00): configura también “Inicio ciclo 4x4” en Dashboard al generar reporte.</p>
              <p className="mt-1">Para trabajadores nuevos en Workera: ve a “Empleados”, carga la lista y usa “Agregar desde Workera”.</p>
            </div>
          </CardContent>
        </Card>
      )}

{mainTab === 'conexion' && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <CardTitle className="flex items-center gap-2 text-base"><Wifi className="h-4 w-4" />Estado de la conexión Workera</CardTitle>
              <div className="flex items-center gap-2 flex-wrap">
                {currentMode === 'cloudflare' && <Badge variant="outline" className="text-blue-600 border-blue-300"><Cloud className="h-3 w-3 mr-1" /> Cloudflare</Badge>}
                {currentMode === 'direct' && <Badge variant="outline" className="text-purple-600 border-purple-300"><Globe className="h-3 w-3 mr-1" /> Directo</Badge>}
                {currentMode === 'proxy' && <Badge variant="outline" className="text-gray-500 border-gray-300">Proxy</Badge>}
                {connection.status === 'connected' && <Badge className="bg-green-100 text-green-700 border-green-200"><Wifi className="h-3 w-3 mr-1" /> Conectado</Badge>}
                {connection.status === 'error' && <Badge variant="destructive"><WifiOff className="h-3 w-3 mr-1" /> Error</Badge>}
                {connection.status === 'testing' && <Badge variant="secondary"><Loader2 className="h-3 w-3 mr-1 animate-spin" /> Probando...</Badge>}
                {connection.status === 'idle' && <Badge variant="secondary"><WifiOff className="h-3 w-3 mr-1" /> Sin probar</Badge>}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {connection.status === 'error' && connection.error && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700"><p className="font-medium mb-1">Error de conexión:</p><p className="text-xs font-mono break-all">{connection.error}</p></div>
            )}
            <div className="flex items-center gap-2 flex-wrap">
              <Button size="sm" onClick={handleTestConnection} disabled={connection.status === 'testing' || !hasCreds}>
                {connection.status === 'testing' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Wifi className="h-4 w-4 mr-2" />} Probar Conexión
              </Button>
              {connection.status === 'connected' && <span className="text-xs text-muted-foreground">Última prueba: {(connection as any).lastChecked || new Date().toLocaleString('es-CL')}</span>}
            </div>
            <div className="border-t pt-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium">Credenciales Workera API</p>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="ghost" className="h-6 text-xs px-2" onClick={async()=>{ try{ const r=await fetch('/api/workera/credentials'); if(r.ok){ const d=await r.json(); if(d.configured){ setApiUserInput(d.apiUser||''); setApiKeyInput(d.apiKey||''); setCredentials({ apiUser: d.apiUser||'', apiKey: d.apiKey||'' }); setHasCreds(true); toast.success('Credenciales cargadas del servidor') } else { toast.info('No hay credenciales en el servidor. Ingrésalas manualmente.') } } } catch { toast.error('Error al cargar credenciales') } }}>Cargar del servidor</Button>
                  <Button size="sm" variant="ghost" className="h-6 text-xs px-2" onClick={() => setConfigOpen(!configOpen)}>{configOpen ? <EyeOff className="h-3 w-3 mr-1" /> : <Eye className="h-3 w-3 mr-1" />} {configOpen ? 'Ocultar' : 'Configurar'}</Button>
                </div>
              </div>
              {configOpen && (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div><label className="text-xs text-muted-foreground mb-1 block">API_USER (email)</label><Input type="email" value={apiUserInput} onChange={(e)=>setApiUserInput(e.target.value)} placeholder="usuario@empresa.cl" className="h-8 text-sm" /></div>
                    <div><label className="text-xs text-muted-foreground mb-1 block">API_KEY</label><Input type="password" value={apiKeyInput} onChange={(e)=>setApiKeyInput(e.target.value)} placeholder="Tu API Key de Workera" className="h-8 text-sm" /></div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={async()=>{ const u=apiUserInput.trim(); const k=apiKeyInput.trim(); if(!u||!k){toast.error('Ingresa API_USER y API_KEY');return;} setCredentials({apiUser:u,apiKey:k}); setHasCreds(true); try { await fetch('/api/workera/credentials',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({apiUser:u,apiKey:k})}); toast.success('Credenciales guardadas (este dispositivo y servidor)') } catch { toast.success('Credenciales guardadas en este dispositivo') } }}><Save className="h-3 w-3 mr-1" /> Guardar credenciales</Button>
                    {hasCreds && <Badge variant="outline" className="text-green-600 border-green-300 text-[10px]">Credenciales configuradas</Badge>}
                  </div>
                  <p className="text-[10px] text-muted-foreground">Se guardan localmente y se envían al proxy con cada consulta. Se guardan automáticamente al presionar “Probar Conexión”.</p>
                </div>
              )}
            </div>
            {connection.status === 'connected' && (connection as any).data && (
              <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-xs text-green-700 font-mono whitespace-pre-wrap max-h-32 overflow-auto">{JSON.stringify((connection as any).data, null, 2).slice(0, 500)}</div>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={!!selectedAttendance} onOpenChange={() => setSelectedAttendance(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle className="text-base">Detalle de Marcación</DialogTitle></DialogHeader>
          {selectedAttendance && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <div><p className="text-xs text-muted-foreground">Empleado</p><p className="font-medium">{selectedAttendance.employee?.name} {selectedAttendance.employee?.lastName}</p></div>
                <div><p className="text-xs text-muted-foreground">Código</p><p className="font-mono">{selectedAttendance.employee?.code}</p></div>
                <div><p className="text-xs text-muted-foreground">Fecha/Hora</p><p>{new Date(selectedAttendance.attendanceDate).toLocaleString('es-CL')}</p></div>
                <div><p className="text-xs text-muted-foreground">Tipo</p><Badge variant="outline">{ATTENDANCE_TYPE_LABELS[selectedAttendance.attendanceType] || selectedAttendance.attendanceType}</Badge></div>
                {selectedAttendance.markedBy && <div><p className="text-xs text-muted-foreground">Método</p><p>{selectedAttendance.markedBy}</p></div>}
                {selectedAttendance.message && <div className="col-span-2"><p className="text-xs text-muted-foreground">Mensaje</p><p>{selectedAttendance.message}</p></div>}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
