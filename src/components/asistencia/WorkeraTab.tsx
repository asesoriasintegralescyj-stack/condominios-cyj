'use client'

import { useState, useEffect, useCallback } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import {
  Wifi, WifiOff, RefreshCw, Loader2, Search, Users, Clock,
  MapPin, ChevronDown, ChevronRight, Eye, CalendarDays,
  AlertTriangle, CheckCircle, Info, Database, Zap,
} from 'lucide-react'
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
  const hasTurnos = keys.some(k=>/turnos*1/i.test(k)) && keys.some(k=>/turnos*2/i.test(k));
  if(hasTurnos){
    const week = getISOWeek(date);
    const useTurno1 = week % 2 === 1; // odd weeks Turno 1, even Turno 2
    const t1 = keys.find(k=>/turnos*1/i.test(k)) || keys[0];
    const t2 = keys.find(k=>/turnos*2/i.test(k)) || keys[1] || keys[0];
    const turnoKey = useTurno1 ? t1 : t2;
    return { turnoKey, turnoMap: sched[turnoKey] || {} };
  }
  // fallback
  const k = sched['Normal'] ? 'Normal' : keys[0];
  return { turnoKey: k, turnoMap: sched[k] || {} };
}
function normalizeName(v:string){ return v.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/s+/g,' ').trim(); }
function findScheduleForWorker(name:string){ const n=normalizeName(name); let bestKey=''; let bestScore=0; for(const k of Object.keys(DEFAULT_SCHEDULES)){ const nk=normalizeName(k); const kt=nk.split(' ').filter(Boolean); const nt=n.split(' ').filter(Boolean); const score=kt.filter((t:string)=>nt.includes(t)).length; if(score>bestScore){ bestScore=score; bestKey=k; } } return bestScore>=2 ? { key: bestKey, sched: (DEFAULT_SCHEDULES as any)[bestKey] } : null; }
function parseScheduleRange(v:string){ if(!v) return null; const m=v.match(/(d{1,2}:d{2})s*as*(d{1,2}:d{2})/i); if(!m) return null; return {start:m[1], end:m[2]}; }

// ============================================
// WorkeraTab Component
// ============================================
export default function WorkeraTab() {
  const [connection, setConnection] = useState<ConnectionState>({ status: 'idle' })
  const [connectionMode, setConnectionModeState] = useState<ConnectionMode>(getConnectionMode())
  const [activeTab, setActiveTab] = useState<'employees' | 'attendance'>('employees')

  // Employees
  const [employees, setEmployees] = useState<WorkeraEmployee[]>([])
  const [employeesPage, setEmployeesPage] = useState(1)
  const [employeesTotalPages, setEmployeesTotalPages] = useState(1)
  const [employeesTotal, setEmployeesTotal] = useState(0)
  const [employeesSearch, setEmployeesSearch] = useState('')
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

  // Test connection
  const handleTestConnection = useCallback(async () => {
    // Guardar automáticamente lo que esté en los inputs antes de probar
    const u = apiUserInput.trim()
    const k = apiKeyInput.trim()
    if (u || k) setCredentials({ apiUser: u, apiKey: k })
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
      const result = await workeraApi.getEmployees({
        page,
        employees: employeesSearch || undefined,
        branchOffice: branch && branch !== 'all' ? branch : undefined,
      })
      setEmployees(result.data || [])
      setEmployeesPage(result.page)
      setEmployeesTotalPages(result.totalPages)
      setEmployeesTotal(result.totalResult)
    } catch (err: any) {
      toast.error(`Error empleados: ${err.message}`)
    } finally {
      setEmployeesLoading(false)
    }
  }, [employeesSearch, selectedBranch])

  // Load branches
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

  // Auto-conectar si hay credenciales guardadas
  useEffect(() => {
    if (checkHasCredentials() && connection.status === 'idle') {
      handleTestConnection()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-load on connect
  useEffect(() => {
    if (connection.status === 'connected') {
      loadBranches()
      loadEmployees(1)
    }
  }, [connection.status, loadBranches, loadEmployees])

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


  const generateMonthlyReport = async () => {
    setReportLoading(true)
    try {
      const year = Number(reportYear)
      const month = Number(reportMonth)
      const monthStart = new Date(year, month - 1, 1)
      const monthEnd = new Date(year, month, 0)
      const fetchStart = new Date(year, month - 1, 0)
      const fetchEnd = new Date(year, month, 1)
      const startStr = fetchStart.toISOString().slice(0,10)
      const endStr = fetchEnd.toISOString().slice(0,10)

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

      // incluir trabajadores del horario Excel aunque no tengan marcaciones en el mes
      for (const schedName of Object.keys(DEFAULT_SCHEDULES)) {
        const n = normalizeName(schedName)
        const exists = Array.from(byWorker.values()).some((w:any) => {
          const wn = normalizeName(w.name || '')
          const kt = n.split(' ').filter(Boolean)
          const wt = wn.split(' ').filter(Boolean)
          return kt.filter((t:string)=>wt.includes(t)).length >= 2
        })
        if (!exists) {
          byWorker.set('SCHED_' + n.replace(/s+/g,'_'), { code: '-', name: schedName, marks: [] })
        }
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
        const schedMatch = findScheduleForWorker(w.name)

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
          let scheduleLabel = `${expectedEntryTime} → ${String(shiftEndAdj.getHours()).padStart(2,'0')}:${String(shiftEndAdj.getMinutes()).padStart(2,'0')}`
          let isFreeDay = false

          if (schedMatch && !cycleStartDate) {
            const dayName = DAY_NAME_ES[shiftStart.getDay()]
            const picked = pickTurnoForDate((schedMatch as any).sched, shiftStart, selectedTurno)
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
            // mostrar libre solo si hubo marca o para resumen no molestar; lo omitimos para no llenar tabla
            continue
          }

          const windowStart = new Date(shiftStartAdj.getTime() - 2*60*60*1000)
          const windowEnd = new Date(shiftEndAdj.getTime() + 4*60*60*1000)
          const inWindow = marks.filter((m:any, idx:number) => !used.has(idx) && m._dt >= windowStart && m._dt <= windowEnd)
          inWindow.forEach((m:any)=>{ const idx = marks.indexOf(m); if(idx>=0) used.add(idx) })

          const shiftLabelDay = shiftStartAdj.toLocaleDateString('es-CL')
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
          const lateMinutes = Math.max(0, diffMin)
          let status: 'green'|'yellow'|'red' = 'green'
          let label = 'En horario'
          const hasAbsenceType = sortedMarks.some((m:any)=> Number(m.attendanceType)===3)
          if (hasAbsenceType) { status='red'; label='Inasistencia' }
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
        for (const m of leftovers) {
          const dt = m._dt as Date
          const t = dt.toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'}); dayRows.push({ day: dt.toISOString().slice(0,10), shiftLabel: dt.toLocaleDateString('es-CL'), entry: t, exit: '-', m1:t,m2:'-',m3:'-',m4:'-', allMarks:t, lateMinutes: 0, status: 'green', label: 'Marca (fuera de turno configurado)', marks: 1, schedule: '-' })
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
      toast.success(`Reporte generado: ${rows.length} trabajadores, ${all.length} marcaciones`)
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

  return (
    <div className="space-y-4">
      {/* Connection Status */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            {connection.status === 'connected' ? (
              <Wifi className="h-4 w-4 text-green-500" />
            ) : connection.status === 'error' ? (
              <WifiOff className="h-4 w-4 text-red-500" />
            ) : (
              <Wifi className="h-4 w-4 text-gray-400" />
            )}
            Estado de Conexión Workera
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Badges */}
          <div className="flex items-center gap-3 flex-wrap">
            <Badge variant={
              connection.status === 'connected' ? 'default' :
              connection.status === 'error' ? 'destructive' : 'secondary'
            }>
              {connection.status === 'idle' && 'Sin probar'}
              {connection.status === 'testing' && 'Probando...'}
              {connection.status === 'connected' && 'Conectado'}
              {connection.status === 'error' && 'Error'}
            </Badge>
            <Badge variant="outline" className="text-xs">
              Modo: {connectionMode}
            </Badge>
            {connection.diag && (
              <>
                <Badge variant="outline" className="text-xs">
                  Edge: {connection.diag.edgeLocation?.country || '?'} / {connection.diag.edgeLocation?.city || '?'}
                </Badge>
                <Badge variant={connection.diag.credentials === 'env_vars' ? 'default' : 'secondary'} className="text-xs">
                  Creds: {connection.diag.credentials}
                </Badge>
              </>
            )}
          </div>

          {/* Error */}
          {connection.error && (
            <div className="bg-red-50 border border-red-200 rounded-md p-3 text-sm text-red-700 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{connection.error}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={handleTestConnection} disabled={connection.status === 'testing'}>
              {connection.status === 'testing' ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
              Probar Conexión
            </Button>
            <Button size="sm" variant="outline" onClick={loadServerCredentials}>
              Cargar credenciales servidor
            </Button>
            <Select value={connectionMode} onValueChange={v => { handleModeChange(v as ConnectionMode) }}>
              <SelectTrigger className="h-8 text-xs w-[260px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="proxy">Proxy (Vercel / recomendado)</SelectItem>
                <SelectItem value="cloudflare">Cloudflare Worker</SelectItem>
                <SelectItem value="direct">Directo navegador (puede fallar por CORS)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Recomendado: <b>Proxy</b>. Si hay geo-block, prueba <b>Cloudflare</b>. "Directo" solo funciona si Workera permite CORS desde el navegador.
          </p>

          {/* Credenciales */}
          <Collapsible open={configOpen} onOpenChange={setConfigOpen}>
            <CollapsibleTrigger className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              {configOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              Configuración de credenciales Workera (API_USER / API_KEY)
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-3">
              <div className="bg-muted/50 rounded-lg p-3 space-y-2">
                <p className="text-xs text-muted-foreground">
                  Ingresa las credenciales API de Workera (no el correo/contraseña de login web). Se guardan solo en este navegador.
                </p>
                <div className="space-y-2">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">API_USER</label>
                    <Input
                      placeholder="Ej: administracion... o código API"
                      value={apiUserInput}
                      onChange={(e) => setApiUserInput(e.target.value)}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-muted-foreground uppercase">API_KEY</label>
                    <Input
                      type="password"
                      placeholder="Pega aquí la API Key de Workera"
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Button size="sm" variant="outline" onClick={() => { setCredentials({ apiUser: apiUserInput.trim(), apiKey: apiKeyInput.trim() }); toast.success('Credenciales guardadas en este navegador'); }}>
                    Guardar credenciales
                  </Button>
                  {checkHasCredentials() ? (
                    <span className="flex items-center gap-1 text-emerald-600 text-xs"><CheckCircle className="h-3 w-3" /> Credenciales configuradas</span>
                  ) : (
                    <span className="flex items-center gap-1 text-orange-500 text-xs"><AlertTriangle className="h-3 w-3" /> Faltan credenciales</span>
                  )}
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Importante: <b>API_USER</b> es el usuario API/correo de Workera (ej: administracionlagunanorte@gmail.com), <b>API_KEY</b> es la llave larga.
                </p>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </CardContent>
      </Card>

      {/* Main content */}
      {connection.status === 'connected' && (
        <>
          {/* Tab selector */}
          <div className="flex gap-2">
            <Button size="sm" variant={activeTab === 'employees' ? 'default' : 'outline'} onClick={() => setActiveTab('employees')}>
              <Users className="h-3 w-3" /> Empleados
            </Button>
            <Button size="sm" variant={activeTab === 'attendance' ? 'default' : 'outline'} onClick={() => setActiveTab('attendance')}>
              <Clock className="h-3 w-3" /> Asistencia
            </Button>
          </div>


          {/* REPORTE MENSUAL */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Reporte mensual (atrasos / inasistencias)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2 items-end">
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Mes</label>
                  <Input type="number" min={1} max={12} value={reportMonth} onChange={e=>setReportMonth(e.target.value)} className="h-8 w-24" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Año</label>
                  <Input type="number" min={2020} max={2100} value={reportYear} onChange={e=>setReportYear(e.target.value)} className="h-8 w-28" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Hora entrada esperada</label>
                  <Input type="time" value={expectedEntryTime} onChange={e=>setExpectedEntryTime(e.target.value)} className="h-8 w-32" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Tolerancia atraso (min)</label>
                  <Input type="number" min={0} max={120} value={toleranceMinutes} onChange={e=>setToleranceMinutes(Number(e.target.value||0))} className="h-8 w-28" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Horas turno</label>
                  <Input type="number" min={1} max={24} value={shiftHours} onChange={e=>setShiftHours(Number(e.target.value||12))} className="h-8 w-20" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Ciclo trabajo (días)</label>
                  <Input type="number" min={1} max={31} value={workDaysCycle} onChange={e=>setWorkDaysCycle(Number(e.target.value||4))} className="h-8 w-20" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Ciclo descanso (días)</label>
                  <Input type="number" min={0} max={31} value={restDaysCycle} onChange={e=>setRestDaysCycle(Number(e.target.value||4))} className="h-8 w-20" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Inicio ciclo 4x4</label>
                  <Input type="date" value={cycleStartDate} onChange={e=>setCycleStartDate(e.target.value)} className="h-8 w-36" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Turno (Excel)</label>
                  <Select value={selectedTurno} onValueChange={setSelectedTurno}>
                    <SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Turno 1">Turno 1</SelectItem>
                      <SelectItem value="Turno 2">Turno 2</SelectItem>
                      <SelectItem value="Normal">Normal</SelectItem>
                      <SelectItem value="Escolar">Escolar</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button size="sm" onClick={generateMonthlyReport} disabled={reportLoading}>
                  {reportLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <CalendarDays className="h-3 w-3" />} Generar reporte
                </Button>
                <Button size="sm" variant="outline" onClick={exportMonthlyReport} disabled={reportRows.length===0}>
                  Exportar PDF
                </Button>
                <Button size="sm" variant="secondary" onClick={syncToAnalisis} disabled={reportLoading || connection.status !== 'connected'} title="Sincroniza marcaciones Workera (rango Desde/Hasta) al módulo Análisis/Aprobaciones">
                  <RefreshCw className={`h-3 w-3 mr-1 ${reportLoading ? 'animate-spin' : ''}`} /> Sincronizar a Análisis
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Semáforo: <span className="text-green-700 font-medium">Verde</span> = en horario (dentro de tolerancia). <span className="text-amber-700 font-medium">Amarillo</span> = atraso (supera tolerancia). <span className="text-red-700 font-medium">Rojo</span> = inasistencia. 
                Horarios de Servicios Generales cargados automáticamente (Excel). Para guardias 4x4 no incluidos en el Excel, usa Hora entrada/Horas turno/Ciclo + Inicio ciclo.
              </p>
              {reportRows.length > 0 && (
                <div className="rounded-md border overflow-auto max-h-[420px]">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Trabajador</TableHead>
                        <TableHead className="text-xs">Código</TableHead>
                        <TableHead className="text-xs">Días</TableHead>
                        <TableHead className="text-xs">En horario</TableHead>
                        <TableHead className="text-xs">Atrasos</TableHead>
                        <TableHead className="text-xs">Min. atraso</TableHead>
                        <TableHead className="text-xs">Inasistencias</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {reportRows.map((r:any) => (
                        <TableRow key={r.code} className="text-xs">
                          <TableCell className="font-medium">{r.name}</TableCell>
                          <TableCell className="font-mono">{r.code}</TableCell>
                          <TableCell>{r.totalDays}</TableCell>
                          <TableCell className="text-green-700 font-semibold">{r.onTime}</TableCell>
                          <TableCell className="text-amber-700 font-semibold">{r.late}</TableCell>
                          <TableCell>{r.lateMinutesTotal}</TableCell>
                          <TableCell className="text-red-700 font-semibold">{r.absent}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
          {/* EMPLOYEES TAB */}
          {activeTab === 'employees' && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center justify-between text-base">
                  <span className="flex items-center gap-2">
                    <Users className="h-4 w-4" />
                    Empleados Workera
                    <Badge variant="secondary" className="text-xs">{employeesTotal} total</Badge>
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {/* Filters */}
                <div className="flex flex-wrap gap-2 items-end">
                  <div className="flex-1 min-w-[200px]">
                    <label className="text-xs text-muted-foreground mb-1 block">Nombre / código ficha</label>
                    <div className="flex gap-1">
                      <Input
                        placeholder="Ej: Chris Godoy"
                        value={employeesSearch}
                        onChange={e => setEmployeesSearch(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && loadEmployees(1)}
                        className="h-8 text-sm"
                      />
                      <Button size="sm" variant="outline" onClick={() => loadEmployees(1)}>
                        <Search className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                  <div className="min-w-[180px]">
                    <label className="text-xs text-muted-foreground mb-1 block">Sucursal</label>
                    <Select value={selectedBranch} onValueChange={v => { setSelectedBranch(v); loadEmployees(1, v) }}>
                      <SelectTrigger className="h-8 text-sm">
                        <SelectValue placeholder="Todas" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas</SelectItem>
                        {branches.filter(b => b.status === 'ACTIVO').map(b => (
                          <SelectItem key={b.code} value={b.code}>{b.name} ({b.code})</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Table */}
                {employeesLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                  </div>
                ) : employees.length === 0 ? (
                  <div className="text-center py-12 text-muted-foreground">
                    <Users className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    <p className="text-sm">No se encontraron empleados</p>
                  </div>
                ) : (
                  <>
                    <div className="rounded-md border overflow-auto max-h-[500px]">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-xs">Código</TableHead>
                            <TableHead className="text-xs">Nombre</TableHead>
                            <TableHead className="text-xs">RUT</TableHead>
                            <TableHead className="text-xs">Sucursal</TableHead>
                            <TableHead className="text-xs">Estado</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {employees.map((emp) => (
                            <TableRow key={emp.code} className="text-sm cursor-pointer hover:bg-muted/50"
                              onClick={() => {
                                setSelectedEmployeeCode(emp.code)
                                setActiveTab('attendance')
                              }}>
                              <TableCell className="font-mono text-xs">{emp.code}</TableCell>
                              <TableCell>
                                <div className="font-medium">{emp.name} {emp.lastName}</div>
                                {emp.corporateMail && <div className="text-xs text-muted-foreground">{emp.corporateMail}</div>}
                              </TableCell>
                              <TableCell className="text-xs font-mono">{emp.identification}</TableCell>
                              <TableCell className="text-xs">{emp.branchOfficeName}</TableCell>
                              <TableCell>
                                <Badge variant={emp.employeeStatus === 'ACTIVO' ? 'default' : 'secondary'} className="text-xs">
                                  {emp.employeeStatus}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    {employeesTotalPages > 1 && (
                      <div className="flex items-center justify-between text-xs">
                        <span>Página {employeesPage} de {employeesTotalPages}</span>
                        <div className="flex gap-1">
                          <Button size="sm" variant="outline" disabled={employeesPage <= 1} onClick={() => loadEmployees(employeesPage - 1)}>Anterior</Button>
                          <Button size="sm" variant="outline" disabled={employeesPage >= employeesTotalPages} onClick={() => loadEmployees(employeesPage + 1)}>Siguiente</Button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          )}

          {/* ATTENDANCE TAB */}
          {activeTab === 'attendance' && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center justify-between text-base">
                  <span className="flex items-center gap-2">
                    <Clock className="h-4 w-4" />
                    Registros de Asistencia
                    <Badge variant="secondary" className="text-xs">{attendanceTotal} registros</Badge>
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {/* Filters */}
                <div className="flex flex-wrap gap-2 items-end">
                  <div className="min-w-[130px]">
                    <label className="text-xs text-muted-foreground mb-1 block">Desde</label>
                    <Input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} className="h-8 text-sm" />
                  </div>
                  <div className="min-w-[130px]">
                    <label className="text-xs text-muted-foreground mb-1 block">Hasta</label>
                    <Input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} className="h-8 text-sm" />
                  </div>
                  <div className="flex-1 min-w-[180px]">
                    <label className="text-xs text-muted-foreground mb-1 block">Nombre / código ficha</label>
                    <Input placeholder="Nombre o código (vacío = todos)" value={selectedEmployeeCode} onChange={e => setSelectedEmployeeCode(e.target.value)} className="h-8 text-sm" />
                  </div>
                  <div className="min-w-[160px]">
                    <label className="text-xs text-muted-foreground mb-1 block">Sucursal</label>
                    <Select value={selectedBranch} onValueChange={(v) => { setSelectedBranch(v); /* recarga por efecto */ }}>
                      <SelectTrigger className="h-8 text-sm">
                        <SelectValue placeholder="Todas" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas</SelectItem>
                        {branches.filter(b => b.status === 'ACTIVO').map(b => (
                          <SelectItem key={b.code} value={b.code}>{b.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Table */}
                {attendanceLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                  </div>
                ) : attendance.length === 0 ? (
                  <div className="text-center py-12 text-muted-foreground">
                    <Clock className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    <p className="text-sm">No hay registros para este período</p>
                  </div>
                ) : (
                  <>
                    <div className="rounded-md border overflow-auto max-h-[500px]">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-xs">Fecha/Hora</TableHead>
                            <TableHead className="text-xs">Empleado</TableHead>
                            <TableHead className="text-xs">Tipo</TableHead>
                            <TableHead className="text-xs">Estado</TableHead>
                            <TableHead className="text-xs">Origen</TableHead>
                            <TableHead className="text-xs"></TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {attendance.map((att, idx) => (
                            <TableRow key={idx} className="text-sm">
                              <TableCell className="text-xs font-mono whitespace-nowrap">
                                {new Date(att.attendanceDate).toLocaleString('es-CL', {
                                  day: '2-digit', month: '2-digit',
                                  hour: '2-digit', minute: '2-digit',
                                })}
                              </TableCell>
                              <TableCell>
                                <div className="font-medium text-xs">{att.employee?.name} {att.employee?.lastName}</div>
                                <div className="text-xs text-muted-foreground font-mono">Ficha: {att.employee?.code}</div>
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline" className="text-xs">
                                  {ATTENDANCE_TYPE_LABELS[att.attendanceType] || `Tipo ${att.attendanceType}`}
                                </Badge>
                              </TableCell>
                              <TableCell>
                                <Badge variant={att.attendanceStatus === 'ACTIVO' ? 'default' : 'secondary'} className="text-xs">
                                  {att.attendanceStatus}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-xs">{att.originCode || att.origin}</TableCell>
                              <TableCell>
                                <Button size="sm" variant="ghost" className="h-6 w-6 p-0" onClick={() => setSelectedAttendance(att)}>
                                  <Eye className="h-3 w-3" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    {attendanceTotalPages > 1 && (
                      <div className="flex items-center justify-between text-xs">
                        <span>Página {attendancePage} de {attendanceTotalPages} ({attendanceTotal} total)</span>
                        <div className="flex gap-1">
                          <Button size="sm" variant="outline" disabled={attendancePage <= 1} onClick={() => loadAttendance(attendancePage - 1)}>Anterior</Button>
                          <Button size="sm" variant="outline" disabled={attendancePage >= attendanceTotalPages} onClick={() => loadAttendance(attendancePage + 1)}>Siguiente</Button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          )}

          {/* Attendance Detail Dialog */}
          <Dialog open={!!selectedAttendance} onOpenChange={() => setSelectedAttendance(null)}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>Detalle de Marcación</DialogTitle>
                <DialogDescription>Información completa del registro</DialogDescription>
              </DialogHeader>
              {selectedAttendance && (
                <div className="space-y-3 text-sm">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-muted-foreground text-xs">Empleado</span>
                      <p className="font-medium">{selectedAttendance.employee?.name} {selectedAttendance.employee?.lastName}</p>
                      <p className="text-xs font-mono">Ficha: {selectedAttendance.employee?.code} | RUT: {selectedAttendance.employee?.identification}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground text-xs">Fecha/Hora</span>
                      <p className="font-medium font-mono">{new Date(selectedAttendance.attendanceDate).toLocaleString('es-CL')}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-muted-foreground text-xs">Tipo</span>
                      <Badge variant="outline">{ATTENDANCE_TYPE_LABELS[selectedAttendance.attendanceType] || `Tipo ${selectedAttendance.attendanceType}`}</Badge>
                    </div>
                    <div>
                      <span className="text-muted-foreground text-xs">Estado</span>
                      <Badge variant={selectedAttendance.attendanceStatus === 'ACTIVO' ? 'default' : 'secondary'}>{selectedAttendance.attendanceStatus}</Badge>
                    </div>
                  </div>
                  <div className="border-t pt-2 space-y-1.5">
                    <div className="flex items-center gap-2 text-xs">
                      <Info className="h-3 w-3 text-muted-foreground" />
                      <span className="text-muted-foreground">Origen:</span>
                      <span>{selectedAttendance.origin} ({selectedAttendance.originCode})</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <Info className="h-3 w-3 text-muted-foreground" />
                      <span className="text-muted-foreground">Dispositivo:</span>
                      <span>{selectedAttendance.deviceName || 'N/A'}</span>
                    </div>
                    {selectedAttendance.address && (
                      <div className="flex items-center gap-2 text-xs">
                        <MapPin className="h-3 w-3 text-muted-foreground" />
                        <span className="text-muted-foreground">Dirección:</span>
                        <span>{selectedAttendance.address}</span>
                      </div>
                    )}
                    {selectedAttendance.isMobile && selectedAttendance.coordinatesMobile && (
                      <div className="flex items-center gap-2 text-xs">
                        <MapPin className="h-3 w-3 text-muted-foreground" />
                        <span className="text-muted-foreground">GPS:</span>
                        <span className="font-mono">{selectedAttendance.coordinatesMobile}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-2 text-xs">
                      <Info className="h-3 w-3 text-muted-foreground" />
                      <span className="text-muted-foreground">Sucursal:</span>
                      <span>{(selectedAttendance.employee as any)?.branchOffice || (selectedAttendance as any).branchOffice?.name || 'N/A'}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <Info className="h-3 w-3 text-muted-foreground" />
                      <span className="text-muted-foreground">Empresa:</span>
                      <span>{(selectedAttendance.employee as any)?.companyName || 'N/A'}</span>
                    </div>
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  )
}
