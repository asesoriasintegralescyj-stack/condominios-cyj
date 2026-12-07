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
  const [reportLoading, setReportLoading] = useState(false)
  const [reportRows, setReportRows] = useState<any[]>([])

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
      const start = new Date(year, month - 1, 1)
      const end = new Date(year, month, 0)
      const startStr = start.toISOString().slice(0,10)
      const endStr = end.toISOString().slice(0,10)

      // traer todas las páginas
      let page = 1
      let totalPages = 1
      const all: WorkeraAttendanceRecord[] = []
      while (page <= totalPages && page <= 50) {
        const res = await workeraApi.getAttendance({ start: startStr, end: endStr, page })
        const data = Array.isArray(res?.data) ? res.data : []
        all.push(...data)
        totalPages = Number(res?.totalPages || 1)
        page++
      }

      // agrupar por trabajador y día
      const byWorker = new Map<string, any>()
      for (const rec of all) {
        const code = String(rec.employee?.code || 'SIN-CODIGO')
        const name = `${rec.employee?.name || ''} ${rec.employee?.lastName || ''}`.trim() || code
        if (!byWorker.has(code)) byWorker.set(code, { code, name, days: new Map(), total: 0, onTime: 0, late: 0, absent: 0, lateMinutesTotal: 0 })
        const w = byWorker.get(code)
        const d = new Date(rec.attendanceDate)
        if (isNaN(d.getTime())) continue
        const dayKey = d.toISOString().slice(0,10)
        if (!w.days.has(dayKey)) w.days.set(dayKey, [])
        w.days.get(dayKey).push(rec)
      }

      const [expH, expM] = expectedEntryTime.split(':').map(Number)
      const rows: any[] = []
      for (const w of byWorker.values()) {
        const dayRows: any[] = []
        for (const [dayKey, recs] of w.days.entries()) {
          // primera marca del día
          const sorted = recs.slice().sort((a:any,b:any)=> new Date(a.attendanceDate).getTime() - new Date(b.attendanceDate).getTime())
          const first = sorted[0]
          const dt = new Date(first.attendanceDate)
          const minutes = dt.getHours()*60 + dt.getMinutes()
          const expected = (expH||0)*60 + (expM||0)
          const diff = minutes - expected // positivo = atraso
          const isLateType = Number(first.attendanceType) === 1
          const lateMinutes = Math.max(0, diff)
          let status: 'green'|'yellow'|'red' = 'green'
          let label = 'En horario'
          if (Number(first.attendanceType) === 3 || String(first.attendanceStatus).toLowerCase().includes('ausen')) {
            status = 'red'; label = 'Inasistencia'
          } else if (isLateType || diff > toleranceMinutes) {
            status = 'yellow'; label = 'Atraso'
          } else {
            status = 'green'; label = 'En horario'
          }
          // si llegó antes o dentro de tolerancia, verde
          if (status !== 'red' && diff <= toleranceMinutes) { status = 'green'; label = 'En horario' }
          // si llegó tarde más allá tolerancia, amarillo
          if (status !== 'red' && diff > toleranceMinutes) { status = 'yellow'; label = 'Atraso' }

          dayRows.push({
            day: dayKey,
            firstMark: dt.toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'}),
            lateMinutes: lateMinutes > 0 ? lateMinutes : 0,
            status,
            label,
            marks: sorted.length,
          })
        }
        dayRows.sort((a,b)=>a.day.localeCompare(b.day))
        const onTime = dayRows.filter(d=>d.status==='green').length
        const late = dayRows.filter(d=>d.status==='yellow').length
        const absent = dayRows.filter(d=>d.status==='red').length
        const lateMinutesTotal = dayRows.filter(d=>d.status==='yellow').reduce((acc,d)=>acc+(d.lateMinutes||0),0)
        rows.push({ code: w.code, name: w.name, onTime, late, absent, lateMinutesTotal, totalDays: dayRows.length, days: dayRows })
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

  const exportMonthlyReport = async () => {
    if (reportRows.length === 0) { toast.error('Primero genera el reporte'); return }
    const { default: jsPDF } = await import('jspdf')
    const { default: autoTable } = await import('jspdf-autotable')
    const doc = new jsPDF({ unit:'mm', format:'a4' })
    doc.setFillColor(15,32,68)
    doc.rect(0,0,210,28,'F')
    doc.setTextColor(255,255,255)
    doc.setFontSize(14)
    doc.text('REPORTE MENSUAL ASISTENCIA WORKERA', 14, 14)
    doc.setFontSize(9)
    doc.text(`Periodo: ${reportMonth}/${reportYear} | Entrada esperada: ${expectedEntryTime} | Tolerancia: ${toleranceMinutes} min | Generado: ${new Date().toLocaleString('es-CL')}`, 14, 22)
    doc.setTextColor(0,0,0)

    autoTable(doc, {
      startY: 34,
      head: [['Trabajador','Código','Días marcados','En horario (verde)','Atrasos (amarillo)','Min. atraso total','Inasistencias (rojo)']],
      body: reportRows.map(r=>[r.name, r.code, String(r.totalDays), String(r.onTime), String(r.late), String(r.lateMinutesTotal), String(r.absent)]),
      styles:{fontSize:8, cellPadding:2},
      headStyles:{fillColor:[15,32,68]},
    })

    let y = (doc as any).lastAutoTable?.finalY + 8 || 60
    for (const r of reportRows) {
      if (y > 250) { doc.addPage(); y = 20 }
      doc.setFontSize(10)
      doc.text(`${r.name} (${r.code})`, 14, y)
      y += 2
      autoTable(doc, {
        startY: y,
        head: [['Día','Primera marca','Min. atraso','Estado','Marcas']],
        body: r.days.map((d:any)=>[d.day, d.firstMark, String(d.lateMinutes), d.label, String(d.marks)]),
        styles:{fontSize:7, cellPadding:1.5},
        headStyles:{fillColor:[51,65,85]},
        didParseCell: function(data:any){
          if(data.section==='body' && data.column.index===3){
            const v = data.cell.raw
            if(v==='En horario'){ data.cell.styles.textColor=[22,101,52]; data.cell.styles.fontStyle='bold' }
            if(v==='Atraso'){ data.cell.styles.textColor=[180,83,9]; data.cell.styles.fontStyle='bold' }
            if(v==='Inasistencia'){ data.cell.styles.textColor=[185,28,28]; data.cell.styles.fontStyle='bold' }
          }
        }
      })
      y = (doc as any).lastAutoTable.finalY + 6
    }
    doc.save(`reporte-asistencia-workera-${reportYear}-${reportMonth}.pdf`)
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
                <Button size="sm" onClick={generateMonthlyReport} disabled={reportLoading}>
                  {reportLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <CalendarDays className="h-3 w-3" />} Generar reporte
                </Button>
                <Button size="sm" variant="outline" onClick={exportMonthlyReport} disabled={reportRows.length===0}>
                  Exportar PDF
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Semáforo: <span className="text-green-700 font-medium">Verde</span> = en horario (dentro de tolerancia). <span className="text-amber-700 font-medium">Amarillo</span> = atraso (supera tolerancia). <span className="text-red-700 font-medium">Rojo</span> = inasistencia (tipo ausencia). La tardanza se calcula contra la primera marca del día.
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
                    <label className="text-xs text-muted-foreground mb-1 block">Código ficha</label>
                    <div className="flex gap-1">
                      <Input
                        placeholder="Ej: 12345678"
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
                    <label className="text-xs text-muted-foreground mb-1 block">Código ficha</label>
                    <Input placeholder="Todos" value={selectedEmployeeCode} onChange={e => setSelectedEmployeeCode(e.target.value)} className="h-8 text-sm" />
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
