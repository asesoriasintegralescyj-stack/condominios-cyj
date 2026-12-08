import WorkeraTab from '@/components/asistencia/WorkeraTab'

interface AsistenciaModuleProps {
  userRole?: string
}

export function AsistenciaModule({ userRole }: AsistenciaModuleProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-xl font-bold text-[#0f2044]">Control de Asistencia</h2>
          <p className="text-xs text-gray-500">
            Información directa desde Workera (conexión automática). Reporte por trabajador según horarios configurados.
          </p>
        </div>
      </div>

      <WorkeraTab />
    </div>
  )
}

export default AsistenciaModule
