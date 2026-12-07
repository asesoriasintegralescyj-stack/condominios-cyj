import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'

type AnyRow = Record<string, any>

const safe = (v: any) => (v === null || v === undefined || v === '' ? '-' : String(v))
const money = (n: any) => {
  const num = Number(n || 0)
  return '$' + num.toLocaleString('es-CL')
}

function addHeader(doc: jsPDF, title: string, subtitle?: string) {
  doc.setFillColor(15, 32, 68)
  doc.rect(0, 0, 210, 28, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(16)
  doc.text(title, 14, 14)
  doc.setFontSize(9)
  doc.text(subtitle || `Generado: ${new Date().toLocaleString('es-CL')}`, 14, 22)
  doc.setTextColor(0, 0, 0)
}

async function loadImageAsDataUrl(url: string): Promise<string | null> {
  try {
    if (!url) return null
    if (url.startsWith('data:image')) return url
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

function getPhotos(raw: any): string[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw.filter(Boolean)
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed.filter(Boolean) : []
    } catch {
      return raw.startsWith('data:image') ? [raw] : []
    }
  }
  return []
}

export async function exportOTsMasivoPDF(ordenes: AnyRow[]) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  let first = true

  for (const ot of ordenes) {
    if (!first) doc.addPage()
    first = false
    addHeader(doc, `CARÁTULA OT ${safe(ot.otNum)}`, safe(ot.titulo))

    autoTable(doc, {
      startY: 34,
      head: [['Campo', 'Valor']],
      body: [
        ['N° OT', safe(ot.otNum)],
        ['Título', safe(ot.titulo)],
        ['Tipo', safe(ot.tipo)],
        ['Prioridad', safe(ot.prioridad)],
        ['Estado', safe(ot.estado)],
        ['Ubicación', safe(ot.ubicacion)],
        ['Fecha inicio', safe(ot.fechaInicio || ot.fechaInicioReal)],
        ['Fecha límite/fin', safe(ot.fechaLimite || ot.fechaFinReal)],
        ['Responsable/Asignado', safe(ot.asignado?.nombre || ot.creadoPorNombre)],
        ['Centro de costo', safe(ot.centroCosto?.nombre || ot.centroCosto?.codigo)],
        ['Costo estimado', money(ot.costoEstimado)],
        ['Costo real', money(ot.costoReal)],
        ['Progreso', `${Number(ot.progreso || 0)}%`],
        ['Descripción', safe(ot.descripcion)],
      ],
      styles: { fontSize: 9, cellPadding: 2 },
      headStyles: { fillColor: [15, 32, 68] },
      columnStyles: { 0: { cellWidth: 45, fontStyle: 'bold' } },
    })

    let y = (doc as any).lastAutoTable?.finalY ? (doc as any).lastAutoTable.finalY + 8 : 120

    const materiales = Array.isArray(ot.materiales) ? ot.materiales : []
    if (materiales.length > 0) {
      if (y > 250) { doc.addPage(); y = 20 }
      doc.setFontSize(11); doc.text('Materiales', 14, y); y += 2
      autoTable(doc, {
        startY: y,
        head: [['Descripción', 'Cant.', 'Unidad', 'P.Unit', 'Total']],
        body: materiales.map((m: any) => [safe(m.descripcion), safe(m.cantidad), safe(m.unidad), money(m.precioUnit), money(m.total || (Number(m.cantidad||0)*Number(m.precioUnit||0)))]),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [15, 32, 68] },
      })
      y = (doc as any).lastAutoTable.finalY + 8
    }

    const tareas = Array.isArray(ot.tareas) ? ot.tareas : []
    if (tareas.length > 0) {
      if (y > 250) { doc.addPage(); y = 20 }
      doc.setFontSize(11); doc.text('Tareas / Checklist', 14, y); y += 2
      autoTable(doc, {
        startY: y,
        head: [['Tarea', 'Cant.', 'Estado', 'OK', 'NO OK', 'N/A']],
        body: tareas.map((t: any) => [safe(t.descripcion), safe(t.cantidad), safe(t.estado), t.ok ? 'Sí' : '-', t.noOk ? 'Sí' : '-', t.na ? 'Sí' : '-']),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [15, 32, 68] },
      })
      y = (doc as any).lastAutoTable.finalY + 8
    }

    const fotosAntes = getPhotos(ot.fotosAntes)
    const fotosDespues = getPhotos(ot.fotosDespues)
    const allFotos: { label: string; src: string }[] = [
      ...fotosAntes.map((src) => ({ label: 'Antes', src })),
      ...fotosDespues.map((src) => ({ label: 'Después', src })),
    ].slice(0, 8) // limite para no explotar PDF

    if (allFotos.length > 0) {
      if (y > 220) { doc.addPage(); y = 20 }
      doc.setFontSize(11); doc.text('Fotos', 14, y); y += 4
      let x = 14
      let col = 0
      for (const foto of allFotos) {
        const dataUrl = await loadImageAsDataUrl(foto.src)
        if (!dataUrl) continue
        if (y > 230) { doc.addPage(); y = 20; x = 14; col = 0 }
        try {
          doc.addImage(dataUrl, 'JPEG', x, y, 58, 42)
        } catch {
          try { doc.addImage(dataUrl, 'PNG', x, y, 58, 42) } catch { /* skip */ }
        }
        doc.setFontSize(8); doc.text(foto.label, x, y + 46)
        col++
        if (col % 3 === 0) { col = 0; x = 14; y += 52 } else { x += 62 }
      }
    }
  }

  doc.save(`OTs-masivo-${new Date().toISOString().slice(0,10)}.pdf`)
}

export async function exportSolicitudesMasivoPDF(solicitudes: AnyRow[]) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  addHeader(doc, 'SOLICITUDES DE COMPRA - EXPORTACIÓN MASIVA', `Total: ${solicitudes.length}`)

  autoTable(doc, {
    startY: 34,
    head: [['Código', 'Título', 'Estado', 'Prioridad', 'Origen', 'Total', 'Fecha', 'Solicitante']],
    body: solicitudes.map((s) => [
      safe(s.codigo),
      safe(s.titulo),
      safe(s.estado),
      safe(s.prioridad),
      safe(s.origenCodigo || s.origenTipo),
      money(s.totalEstimado ?? s.total ?? s.montoTotal),
      safe((s.fechaSolicitud || s.createdAt || '').toString().slice(0,10)),
      safe(s.solicitadoPor || s.solicitadoPorNombre),
    ]),
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [15, 32, 68] },
  })

  // Detalle por solicitud (materiales/valores) en páginas siguientes
  for (const s of solicitudes) {
    const materiales = Array.isArray(s.materiales) ? s.materiales : (typeof s.materiales === 'string' ? (()=>{try{return JSON.parse(s.materiales)}catch{return []}})() : [])
    if (materiales.length === 0) continue
    doc.addPage()
    addHeader(doc, `SC ${safe(s.codigo)}`, safe(s.titulo))
    autoTable(doc, {
      startY: 34,
      head: [['Material/Ítem', 'Cant.', 'Unidad', 'P.Unit', 'Total']],
      body: materiales.map((m: any) => [safe(m.nombre || m.descripcion), safe(m.cantidad), safe(m.unidad), money(m.precioUnit || m.precioEstimado), money(m.total || (Number(m.cantidad||0)*Number(m.precioUnit||m.precioEstimado||0)))]),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [15, 32, 68] },
    })
  }

  doc.save(`Solicitudes-compra-masivo-${new Date().toISOString().slice(0,10)}.pdf`)
}

export async function exportProyectosMasivoPDF(proyectos: AnyRow[]) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  let first = true
  for (const p of proyectos) {
    if (!first) doc.addPage()
    first = false
    addHeader(doc, `PROYECTO ${safe(p.codigo)}`, safe(p.nombre))

    autoTable(doc, {
      startY: 34,
      head: [['Campo', 'Valor']],
      body: [
        ['Código', safe(p.codigo)],
        ['Nombre', safe(p.nombre)],
        ['Categoría', safe(p.categoria)],
        ['Estado', safe(p.estado)],
        ['Ubicación', safe(p.ubicacion)],
        ['Sector', safe(p.sector)],
        ['Responsable', safe(p.responsable)],
        ['Fecha inicio', safe(p.fechaInicio)],
        ['Fecha fin', safe(p.fechaFin)],
        ['Presupuesto prog.', money(p.presProg)],
        ['Presupuesto usado', money(p.presUsado)],
        ['Monto', money(p.monto)],
        ['Avance', `${Number(p.avance || 0)}%`],
        ['Descripción', safe(p.descripcion)],
        ['Notas', safe(p.notas)],
      ],
      styles: { fontSize: 9, cellPadding: 2 },
      headStyles: { fillColor: [15, 32, 68] },
      columnStyles: { 0: { cellWidth: 45, fontStyle: 'bold' } },
    })

    let y = (doc as any).lastAutoTable?.finalY ? (doc as any).lastAutoTable.finalY + 8 : 120
    const tareas = Array.isArray(p.tareas) ? p.tareas : []
    if (tareas.length > 0) {
      if (y > 250) { doc.addPage(); y = 20 }
      doc.setFontSize(11); doc.text('Tareas', 14, y); y += 2
      autoTable(doc, { startY: y, head:[['Tarea','Cant.','Estado']], body: tareas.map((t:any)=>[safe(t.descripcion), safe(t.cantidad), safe(t.estado)]), styles:{fontSize:8}, headStyles:{fillColor:[15,32,68]} })
      y = (doc as any).lastAutoTable.finalY + 8
    }
    const materiales = Array.isArray(p.materiales) ? p.materiales : []
    if (materiales.length > 0) {
      if (y > 250) { doc.addPage(); y = 20 }
      doc.setFontSize(11); doc.text('Materiales', 14, y); y += 2
      autoTable(doc, { startY: y, head:[['Descripción','Cant.','Unidad','P.Unit','Total']], body: materiales.map((m:any)=>[safe(m.descripcion), safe(m.cantidad), safe(m.unidad), money(m.precioUnit), money(m.total)]), styles:{fontSize:8}, headStyles:{fillColor:[15,32,68]} })
      y = (doc as any).lastAutoTable.finalY + 8
    }
  }
  doc.save(`Proyectos-masivo-${new Date().toISOString().slice(0,10)}.pdf`)
}


export async function exportTablaMasivaPDF(title: string, rows: AnyRow[], columns?: {key:string; label:string}[]) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' })
  addHeader(doc, title, 'Total registros: ' + rows.length)
  const cols = columns && columns.length ? columns : (rows[0] ? Object.keys(rows[0]).slice(0,12).map(k=>({key:k,label:k})) : [])
  autoTable(doc, {
    startY: 34,
    head: [cols.map(c=>c.label)],
    body: rows.map(r => cols.map(c => {
      const v = (r as any)[c.key]
      if (v === null || v === undefined) return '-'
      if (typeof v === 'number') return String(v)
      if (Array.isArray(v)) return v.length + ' items'
      if (typeof v === 'object') return JSON.stringify(v).slice(0,60)
      return String(v).slice(0,90)
    })),
    styles: { fontSize: 7, cellPadding: 2, overflow: 'linebreak' },
    headStyles: { fillColor: [15, 32, 68] },
  })
  doc.save(title.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,40) + '-' + new Date().toISOString().slice(0,10) + '.pdf')
}


export async function exportRondasMarcacionesPDF(scans: AnyRow[], opts?: { title?: string; from?: string; to?: string }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const title = opts?.title || 'MARCACIONES DE RONDAS - EXPORTACIÓN MASIVA'
  const subtitle = `Generado: ${new Date().toLocaleString('es-CL')}${opts?.from || opts?.to ? ' | Rango: ' + (opts?.from||'-') + ' a ' + (opts?.to||'-') : ''} | Total: ${scans.length}`
  addHeader(doc, title, subtitle)

  const sorted = [...scans].sort((a,b) => {
    const wa = String(a.scannedBy||'').localeCompare(String(b.scannedBy||''), 'es')
    if (wa !== 0) return wa
    const da = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    return da
  })

  const summaryMap = new Map<string, { trabajador: string; dia: string; marcas: number }>()
  for (const s of sorted) {
    const trabajador = String(s.scannedBy||'Sin nombre')
    const d = new Date(s.createdAt)
    const dia = isNaN(d.getTime()) ? '-' : d.toLocaleDateString('es-CL')
    const key = trabajador + '||' + dia
    const cur = summaryMap.get(key) || { trabajador, dia, marcas: 0 }
    cur.marcas++
    summaryMap.set(key, cur)
  }
  const summary = Array.from(summaryMap.values()).sort((a,b)=> a.trabajador.localeCompare(b.trabajador,'es') || a.dia.localeCompare(b.dia,'es'))

  autoTable(doc, {
    startY: 34,
    head: [['Trabajador', 'Día', 'Marcas realizadas']],
    body: summary.map(r => [r.trabajador, r.dia, String(r.marcas)]),
    styles: { fontSize: 9, cellPadding: 2 },
    headStyles: { fillColor: [15, 32, 68] },
  })

  let y = (doc as any).lastAutoTable?.finalY ? (doc as any).lastAutoTable.finalY + 8 : 60
  if (y > 250) { doc.addPage(); y = 20 }
  doc.setFontSize(11)
  doc.text('Detalle de marcaciones (ordenado por trabajador, día y hora)', 14, y)
  y += 2

  autoTable(doc, {
    startY: y,
    head: [['Trabajador', 'Día', 'Hora', 'Ubicación', 'Código', 'Notas']],
    body: sorted.map(s => {
      const d = new Date(s.createdAt)
      const dia = isNaN(d.getTime()) ? '-' : d.toLocaleDateString('es-CL')
      const hora = isNaN(d.getTime()) ? '-' : d.toLocaleTimeString('es-CL', { hour:'2-digit', minute:'2-digit', second:'2-digit' })
      return [String(s.scannedBy||'-'), dia, hora, String(s.location?.name || s.location?.location || '-'), String(s.location?.code || '-'), String(s.notes || '-')]
    }),
    styles: { fontSize: 8, cellPadding: 2, overflow: 'linebreak' },
    headStyles: { fillColor: [15, 32, 68] },
    columnStyles: { 5: { cellWidth: 45 } },
  })

  doc.save(`marcaciones-rondas-${new Date().toISOString().slice(0,10)}.pdf`)
}
