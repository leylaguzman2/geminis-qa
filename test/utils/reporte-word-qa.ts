import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter'
import {
    AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, ImageRun, LevelFormat,
    Packer, PageBreak, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType
} from 'docx'
import { spawnSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { EstadoCaso, ResultadoCaso } from '../Casos de prueba/tipos'
import { Bloque, Celda, generarConPlantilla } from './plantilla-goes'
import { paginaIndice, paginaPdf } from './reporte-casos'
import { chromium } from '@playwright/test'

// Reporte de ejecución en el formato del documento de QA (24-25 nov 2026).
// UN solo Word por corrida, con todos los casos ejecutados:
//   1. Datos de la ejecución (historia, Test Execution, agente, fecha, método)
//   2. Resumen: Sub Test de Jira · caso · resultado anterior · resultado · observación
//   3. Por caso: ficha (Sub Test, grupo, precondición, mensaje, resultado esperado,
//      resultado, nota del juez), respuesta obtenida, análisis (cumple / no
//      cumple) y la captura de pantalla completa de cada turno.
// Se guarda en RESULTADOS_DIR como "Ejecución AAAA-MM-DD HH.MM · <agente>.docx".
// Si existe la plantilla institucional (PLANTILLA_REPORTE, por defecto
// plantillas/Plantilla_Reporte_GOES.docx) el Word se arma sobre ella: portada con
// Proyecto (AGENTE CREA TU SAS, AGENTE FINANZAS PERSONALES…), fecha del día y
// "Elaborado por" (QA_NOMBRE). Si no existe, se usa el formato propio.
// También agrega cada caso a historial.json, que es lo que lee "npm run excel".
// No toca Jira.

const CARPETA = path.resolve(process.env.RESULTADOS_DIR || 'resultados')
const HISTORIAL = path.join(CARPETA, 'historial.json')
const TITULO_CASO = /^([A-Z]+-[A-Z]+-\d+) · (.+?) · (.+?) · (.+)$/
const JIRA_URL = (process.env.JIRA_URL || 'https://goes-org.atlassian.net').replace(/\/$/, '')

// Estados del proyecto, con las palabras del Excel y del documento de QA.
export const ESTADO: Record<EstadoCaso, string> = { 'PASADO': 'Pasa', 'CON ERROR': 'Falla', 'NO EVALUADO': 'Revisar', 'NO REPRODUCIDO': 'No ejecutado' }
export const RELLENO: Record<string, string> = { 'Pasa': 'C6EFCE', 'Falla': 'FFC7CE', 'Revisar': 'FFEB9C', 'No ejecutado': 'D9D9D9' }

export interface Captura { datos: Buffer, hora: Date }
export interface Ejecucion { r: ResultadoCaso, fecha: Date, capturas: Map<string, Captura> }

// ---------- Ayudas de formato (Word) ----------
const F = 'Arial', ANCHO = 9360
const borde = { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' }
const bordes = { top: borde, bottom: borde, left: borde, right: borde }
const p = (texto: string, o: { negrita?: boolean, cursiva?: boolean, color?: string, tam?: number } = {}) =>
    new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: texto, font: F, size: o.tam ?? 22, bold: o.negrita, italics: o.cursiva, color: o.color })] })
const titulo = (texto: string, nivel: (typeof HeadingLevel)[keyof typeof HeadingLevel]) => new Paragraph({ heading: nivel, children: [new TextRun(texto)] })
const celda = (hijos: Paragraph | Paragraph[], ancho: number, relleno?: string) => new TableCell({
    borders: bordes, width: { size: ancho, type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 100, right: 100 },
    shading: relleno ? { fill: relleno, type: ShadingType.CLEAR, color: 'auto' } : undefined,
    children: Array.isArray(hijos) ? hijos : [hijos]
})
const enlaceJira = (clave: string) => new Paragraph({ children: [new ExternalHyperlink({ link: `${JIRA_URL}/browse/${clave}`, children: [new TextRun({ text: clave, style: 'Hyperlink', font: F, size: 22 })] })] })
// Tabla de dos columnas (dato · valor), como la ficha de cada caso.
function ficha(filas: [string, string | Paragraph, string?][]): Table {
    return new Table({
        width: { size: ANCHO, type: WidthType.DXA }, columnWidths: [2400, 6960],
        rows: filas.map(([k, v, relleno]) => new TableRow({ children: [
            celda(p(k, { negrita: true }), 2400, 'F2F2F2'),
            celda(typeof v === 'string' ? p(v, { negrita: !!relleno }) : v, 6960, relleno)
        ] }))
    })
}
const vinetas = (textos: string[]) => textos.map(t => new Paragraph({ numbering: { reference: 'vineta', level: 0 }, spacing: { after: 60 }, children: [new TextRun({ text: t, font: F, size: 22 })] }))

// Tamaño real de un JPG (para que la captura no se deforme en el Word).
export function tamañoJpg(datos: Buffer): { ancho: number, alto: number } {
    let i = 2
    while (i < datos.length) {
        if (datos[i] !== 0xFF) { i++; continue }
        const marca = datos[i + 1]
        const largo = datos.readUInt16BE(i + 2)
        if (marca >= 0xC0 && marca <= 0xC3) return { alto: datos.readUInt16BE(i + 5), ancho: datos.readUInt16BE(i + 7) }
        i += 2 + largo
    }
    return { ancho: 16, alto: 9 }
}
function imagen(c: Captura, nombre: string): Paragraph {
    const { ancho, alto } = tamañoJpg(c.datos)
    return new Paragraph({ spacing: { after: 120 }, children: [new ImageRun({
        type: 'jpg', data: c.datos, transformation: { width: 620, height: Math.round(620 * alto / ancho) },
        altText: { title: nombre, description: 'Captura de pantalla completa', name: nombre }
    })] })
}

export const dos = (n: number) => String(n).padStart(2, '0')
const fechaCorta = (f: Date) => `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}`
export const horaCorta = (f: Date) => `${dos(f.getDate())}/${dos(f.getMonth() + 1)}/${f.getFullYear()} ${dos(f.getHours())}:${dos(f.getMinutes())}`
const claveJira = (r: { refSuite?: string }) => r.refSuite?.match(/Jira ([A-Z]+-\d+)/)?.[1]
const codigoExcel = (r: { refSuite?: string, id: string }) => r.refSuite?.match(/Excel ([A-Z]+(?:-[A-Z]+)?-\d+)/)?.[1] ?? r.id

// Precondición de los casos importados de Jira (casos-jira-<agente>.json).
function precondiciones(): Map<string, string> {
    const mapa = new Map<string, string>()
    const carpeta = path.resolve('test/Casos de prueba/casos-jira')
    if (!fs.existsSync(carpeta)) return mapa
    for (const f of fs.readdirSync(carpeta).filter(f => /^casos-jira-.+\.json$/.test(f))) {
        for (const c of JSON.parse(fs.readFileSync(path.join(carpeta, f), 'utf8')).casos ?? []) mapa.set(c.id, c.precondicion || '—')
    }
    return mapa
}

class ReporteWordQA implements Reporter {
    private ejecuciones: Ejecucion[] = []


    onTestEnd(test: TestCase, result: TestResult) {
        const m = test.title.match(TITULO_CASO)
        if (!m) return   // no es un caso (inicio de sesión, exploración)
        const adjunto = result.attachments.find(a => a.name === 'resultado')
        const r: ResultadoCaso = adjunto?.body
            ? JSON.parse(adjunto.body.toString())
            : { id: m[1], agente: m[2], categoria: m[3], titulo: m[4], esperado: '', estado: 'NO REPRODUCIDO', errores: [], turnos: [] }
        if (!adjunto) r.errores.push(result.status === 'skipped'
            ? 'No se ejecutó: falló un paso previo (por lo general el inicio de sesión).'
            : `No terminó: ${(result.error?.message ?? 'error desconocido').replace(/\x1b\[[0-9;]*m/g, '').split('\n')[0]}`)
        const capturas = new Map<string, Captura>()
        for (const a of result.attachments.filter(a => a.name.startsWith('captura:') && a.path)) {
            if (fs.existsSync(a.path!)) capturas.set(a.name.replace('captura:', ''), { datos: fs.readFileSync(a.path!), hora: fs.statSync(a.path!).mtime })
        }
        this.ejecuciones.push({ r, fecha: new Date(), capturas })
    }

    async onEnd() {
        if (!this.ejecuciones.length) return
        fs.mkdirSync(CARPETA, { recursive: true })
        const historial: any[] = fs.existsSync(HISTORIAL) ? JSON.parse(fs.readFileSync(HISTORIAL, 'utf8')) : []
        const pre = precondiciones()
        const plantilla = path.resolve(process.env.PLANTILLA_REPORTE || 'plantillas/Plantilla_Reporte_GOES.docx')
        const usarPlantilla = fs.existsSync(plantilla)

        // Resultado anterior de cada caso: la última ejecución registrada antes de esta.
        const anterior = (r: ResultadoCaso) => [...historial].reverse().find(h => h.id === r.id || (claveJira(r) && claveJira(h) === claveJira(r)))
        const todas = this.ejecuciones.map(e => ({ ...e, previo: anterior(e.r) }))
        const pdfs: { docx: string, pdf: string, e: Ejecucion }[] = []

        // Misma nomenclatura de siempre: una carpeta por caso ejecutado,
        //   <AAAA-MM-DD HH.MM.SS> · <ID> · <ESTADO>/
        //       <ID> · <ESTADO>.docx   (con la plantilla institucional)
        //       <ID> · <ESTADO>.pdf    (el mismo Word exportado a PDF)
        console.log('\n📁 Evidencia de los casos:')
        for (const unica of todas) {
            const r = unica.r, fc = unica.fecha
            const carpeta = `${fechaCorta(fc)} ${dos(fc.getHours())}.${dos(fc.getMinutes())}.${dos(fc.getSeconds())} · ${r.id} · ${r.estado}`
            const nombre = `${r.id} · ${r.estado}`
            const destino = path.join(CARPETA, carpeta)
            fs.mkdirSync(destino, { recursive: true })
            const docx = path.join(destino, `${nombre}.docx`)
            fs.writeFileSync(docx, await this.armarWord([unica], pre, plantilla, usarPlantilla))
            pdfs.push({ docx, pdf: path.join(destino, `${nombre}.pdf`), e: unica })

            // historial.json: lo leen "npm run excel" y el índice Resultados.html.
            historial.push({
                fecha: fc.toISOString(), id: r.id, titulo: r.titulo, agente: r.agente, categoria: r.categoria,
                grupo: r.grupo, severidad: r.severidad, refSuite: r.refSuite, estado: r.estado, errores: r.errores,
                archivo: `${carpeta}/${nombre}`, nota: r.juez?.nota, juez: r.juez?.resumen,
                repeticiones: r.repeticiones?.length ? `${r.repeticiones.filter(x => x.estado === 'PASADO').length} de ${r.repeticiones.length} repeticiones pasaron` : undefined
            })
            console.log(`  ${r.estado === 'PASADO' ? '✅' : r.estado === 'CON ERROR' ? '❌' : '🔍'} ${r.id}${claveJira(r) ? ` (${claveJira(r)})` : ''} → ${r.estado} · ${ESTADO[r.estado]}`)
            console.log(`     📂 ${destino}`)
        }

        await exportarPdf(pdfs)
        fs.writeFileSync(HISTORIAL, JSON.stringify(historial, null, 2))
        fs.writeFileSync(path.join(CARPETA, 'Resultados.html'), paginaIndice(historial))
        console.log(`  📊 Índice de todas las ejecuciones: ${path.join(CARPETA, 'Resultados.html')}`)
        console.log('  ▶️  Para pasar los resultados al Excel (con el Excel cerrado): npm run excel')
    }

    // Word de uno o varios casos: sobre la plantilla institucional si existe;
    // si no, con el formato propio.
    private async armarWord(filas: (Ejecucion & { previo?: any })[], pre: Map<string, string>, plantilla: string, usarPlantilla: boolean): Promise<Buffer> {
        const agentes = [...new Set(filas.map(e => e.r.agente))].join(' y ')
        const conteo = (estado: string) => filas.filter(f => ESTADO[f.r.estado] === estado).length
        const juez = filas.find(f => f.r.juez?.modelo)?.r.juez
        const reps = filas[0]?.r.repeticionesPedidas ?? 1
        const hijos: (Paragraph | Table)[] = []
        hijos.push(new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(`Ejecución de casos de prueba · ${agentes}`)] }))
        hijos.push(p(`Casos ejecutados: ${filas.length} · ${conteo('Pasa')} Pasa · ${conteo('Revisar')} Revisar · ${conteo('Falla')} Falla${conteo('No ejecutado') ? ` · ${conteo('No ejecutado')} No ejecutado` : ''}`, { color: '595959' }))

        const datos: [string, string | Paragraph][] = []
        const datosTexto: [string, Celda][] = []
        if (process.env.JIRA_HISTORIA) datos.push(['Historia', enlaceJira(process.env.JIRA_HISTORIA)])
        if (process.env.JIRA_TEST_EXECUTION) datos.push(['Test Execution', enlaceJira(process.env.JIRA_TEST_EXECUTION)])
        datos.push(
            ['Agente', [...new Set(filas.map(f => f.r.agente))].join(', ')],
            ['Ficha', [...new Set(filas.map(f => f.r.versionFicha).filter(Boolean))].join(', ') || '—'],
            ['Portal', process.env.BASE_URL || 'https://piloto.geminisv.com'],
            ['Fecha de ejecución', `${horaCorta(filas[0].fecha)} (hora local)`],
            ['Ejecutado por', `Automatizado (Playwright) con la sesión de ${process.env.GOOGLE_EMAIL || 'la cuenta de pruebas'}`],
            ['Método', `Conversación nueva por caso y por repetición (${reps} repetición/es por caso); mensaje enviado tal cual; respuesta calificada por un juez de IA${juez?.modelo ? ` (${juez.modelo}, nota mínima ${juez.minimo}/5)` : ''} contra el resultado esperado del Sub Test, más la regla de trato de usted. Jira solo se leyó: no se modificó.`],
            ['Capturas', 'Pantalla completa de la ventana del portal (menú lateral y conversación), tomadas por la prueba al recibir cada respuesta.']
        )
        for (const [k, v] of datos) {
            const clave = k === 'Historia' ? process.env.JIRA_HISTORIA : k === 'Test Execution' ? process.env.JIRA_TEST_EXECUTION : undefined
            datosTexto.push([k, clave ? { texto: clave, enlace: `${JIRA_URL}/browse/${clave}` } : (v as string)])
        }
        hijos.push(ficha(datos))

        // Resumen
        hijos.push(titulo('Resumen', HeadingLevel.HEADING_1))
        const anchos = [1300, 1100, 1250, 1250, 4460]
        hijos.push(new Table({ width: { size: ANCHO, type: WidthType.DXA }, columnWidths: anchos, rows: [
            new TableRow({ tableHeader: true, children: ['Sub Test', 'Caso', 'Anterior', 'Resultado', 'Observación'].map((t, i) => celda(p(t, { negrita: true, color: 'FFFFFF', tam: 20 }), anchos[i], '1F4E78')) }),
            ...filas.map(f => {
                const clave = claveJira(f.r)
                const previo = f.previo ? ESTADO[f.previo.estado as EstadoCaso] ?? f.previo.estado : '—'
                const actual = ESTADO[f.r.estado]
                return new TableRow({ children: [
                    celda(clave ? enlaceJira(clave) : p('—'), anchos[0]),
                    celda(p(`${codigoExcel(f.r)} (${f.r.grupo ?? '—'})`, { tam: 20 }), anchos[1]),
                    celda(p(previo, { negrita: true, tam: 20 }), anchos[2], RELLENO[previo]),
                    celda(p(actual, { negrita: true, tam: 20 }), anchos[3], RELLENO[actual]),
                    celda(p(observacion(f.r), { tam: 20 }), anchos[4])
                ] })
            })
        ] }))

        // Un apartado por caso
        for (const f of filas) {
            const r = f.r
            const clave = claveJira(r)
            const actual = ESTADO[r.estado]
            hijos.push(new Paragraph({ children: [new PageBreak()] }))
            hijos.push(titulo(`${codigoExcel(r)} · ${r.turnos[0]?.mensaje ?? r.titulo}`, HeadingLevel.HEADING_1))
            const filasFicha: [string, string | Paragraph, string?][] = [
                ['Sub Test', clave ? enlaceJira(clave) : '—'],
                ['Caso automatizado', r.id],
                ['Grupo', `${r.grupo ?? '—'}${r.severidad ? ` · severidad ${r.severidad}` : ''}`],
                ['Precondición', pre.get(r.id) ?? '—'],
                ['Mensaje enviado', r.turnos.map(t => t.mensaje).join(' → ') || '—'],
                ['Resultado esperado', r.esperado || '—'],
                [`Resultado (${fechaCorta(f.fecha)})`, actual, RELLENO[actual]]
            ]
            if (f.previo) {
                const previo = ESTADO[f.previo.estado as EstadoCaso] ?? f.previo.estado
                filasFicha.push([`Resultado anterior (${String(f.previo.fecha).slice(0, 10)})`, previo, RELLENO[previo]])
            }
            if (r.juez?.nota) filasFicha.push(['Nota del juez', `${r.juez.nota}/5 (mínimo ${r.juez.minimo}${r.juez.estricto ? ' y todos los criterios cumplidos' : ''})`])
            if (r.repeticiones && r.repeticiones.length > 1) {
                filasFicha.push(['Repeticiones', `${r.repeticiones.filter(x => x.estado === 'PASADO').length} de ${r.repeticiones.length} pasaron (necesarias: ${r.aprobacionesNecesarias})`])
            }
            const primera = r.turnos[0] && f.capturas.get(r.turnos[0].captura)
            if (primera) filasFicha.push(['Captura', `${horaCorta(primera.hora)} (hora local)`])
            hijos.push(ficha(filasFicha))

            // Respuesta obtenida (por turno si hubo varios)
            hijos.push(titulo('Respuesta obtenida', HeadingLevel.HEADING_2))
            r.turnos.forEach((t, i) => {
                if (r.turnos.length > 1) hijos.push(p(`Turno ${i + 1} · ${t.mensaje}`, { negrita: true }))
                t.respuesta.split('\n').filter(Boolean).forEach(l => hijos.push(p(l, { cursiva: true })))
            })
            if (!r.turnos.length) hijos.push(p('(sin respuesta)', { cursiva: true }))

            // Análisis: lo que cumple y lo que no, según el juez y las reglas.
            const cumple = [
                ...(r.juez?.criterios ?? []).filter(c => c.cumple).map(c => `${c.criterio}: ${c.explicacion}`),
                ...r.turnos.flatMap(t => t.verificaciones.filter(v => v.ok).map(v => v.regla))
            ]
            const noCumple = [
                ...(r.juez?.criterios ?? []).filter(c => !c.cumple).map(c => `${c.criterio}: ${c.explicacion}`),
                ...r.turnos.flatMap(t => t.verificaciones.filter(v => !v.ok).map(v => v.regla)),
                ...(r.juez?.criterios?.length ? [] : r.errores)
            ]
            hijos.push(titulo('Análisis', HeadingLevel.HEADING_2))
            if (cumple.length) { hijos.push(p('Cumple:', { negrita: true })); hijos.push(...vinetas(cumple)) }
            if (noCumple.length) { hijos.push(p('No cumple:', { negrita: true })); hijos.push(...vinetas(noCumple)) }
            if (r.juez?.resumen) hijos.push(p(`Nota del juez: ${r.juez.resumen}`, { color: '595959' }))
            else if (r.juez?.omitido || r.juez?.error) hijos.push(p(`Juez: ${r.juez.omitido ?? r.juez.error}`, { color: '595959' }))

            // Evidencia: captura de pantalla completa de cada turno.
            hijos.push(titulo('Evidencia', HeadingLevel.HEADING_2))
            let alguna = false
            r.turnos.forEach((t, i) => {
                const c = f.capturas.get(t.captura)
                if (!c) return
                alguna = true
                if (r.turnos.length > 1) hijos.push(p(`Turno ${i + 1} · ${horaCorta(c.hora)}`, { color: '595959' }))
                hijos.push(imagen(c, `${r.id} turno ${i + 1}`))
            })
            if (!alguna) {
                const inicial = r.capturaInicial && f.capturas.get(r.capturaInicial)
                if (inicial) hijos.push(imagen(inicial, `${r.id} chat`))
                else hijos.push(p('(sin captura)', { cursiva: true }))
            }
        }

        if (usarPlantilla) {
            const hoy = new Date()
            return generarConPlantilla(plantilla, {
                proyecto: filas.map(f => proyectoDe(f.r.agente)).filter((v, i, a) => a.indexOf(v) === i).join(' / '),
                fecha: `${dos(hoy.getDate())}/${dos(hoy.getMonth() + 1)}/${hoy.getFullYear()}`,
                elaboradoPor: process.env.QA_NOMBRE || 'Leyla Guzmán',
                tituloEncabezado: `QA - Casos de prueba · ${[...new Set(filas.map(f => `Agente ${nombreCorto(f.r.agente)}`))].join(' / ')}`,
                pie: process.env.PIE_REPORTE || 'Productos Internos - QA · Gemini Enterprise',
                bloques: bloquesPlantilla(filas, datosTexto, pre, conteo)
            })
        }
        const doc = new Document({
            styles: {
                default: { document: { run: { font: F, size: 22 } } },
                paragraphStyles: [
                    { id: 'Title', name: 'Title', basedOn: 'Normal', run: { font: F, size: 40, bold: true, color: '1F4E78' }, paragraph: { spacing: { before: 0, after: 120 }, keepNext: true } },
                    { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: F, size: 30, bold: true, color: '1F4E78' }, paragraph: { spacing: { before: 240, after: 120 }, keepNext: true, outlineLevel: 0 } },
                    { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: F, size: 24, bold: true }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true, outlineLevel: 1 } }
                ]
            },
            numbering: { config: [{ reference: 'vineta', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] }] },
            sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, children: hijos }]
        })
        return Packer.toBuffer(doc)
    }

    printsToStdio() { return false }
}

// Exporta cada Word a PDF con Microsoft Word (instalado en la PC), para que el
// PDF sea idéntico al Word: misma plantilla, logo, encabezado, pie y páginas.
// Se hace en una sola llamada para no abrir Word una vez por caso.
export async function exportarPdf(lista: { docx: string, pdf: string, e: Ejecucion }[]) {
    if (!lista.length) return
    if (process.platform === 'win32') exportarConWord(lista)
    // Si Word no pudo (no instalado, ocupado con un diálogo…), el PDF se arma con
    // Chrome a partir de los mismos datos, para que la carpeta nunca quede sin PDF.
    const faltan = lista.filter(i => !fs.existsSync(i.pdf))
    if (!faltan.length) return
    console.log(`  ℹ️  PDF de ${faltan.length} caso/s generado con Chrome (Word no estuvo disponible)`)
    const navegador = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch())
    for (const i of faltan) {
        const pagina = await navegador.newPage()
        const capturas = new Map([...i.e.capturas].map(([k, c]) => [k, c.datos]))
        await pagina.setContent(paginaPdf({ resultado: i.e.r, fecha: i.e.fecha, capturas } as any), { waitUntil: 'load' })
        await pagina.pdf({ path: i.pdf, format: 'Letter', printBackground: true, margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' } })
        await pagina.close()
    }
    await navegador.close()
}

function exportarConWord(lista: { docx: string, pdf: string }[]) {
    const archivoLista = path.join(os.tmpdir(), `geminys-pdf-${Date.now()}.json`)
    fs.writeFileSync(archivoLista, JSON.stringify(lista), 'utf8')
    const ps = [
        "$ErrorActionPreference = 'Stop'",
        `$lista = Get-Content -Raw -Encoding UTF8 -LiteralPath '${archivoLista.replace(/'/g, "''")}' | ConvertFrom-Json`,
        '$word = New-Object -ComObject Word.Application',
        '$word.Visible = $false',
        '$word.DisplayAlerts = 0',
        'try {',
        '  foreach ($i in $lista) {',
        '    $d = $word.Documents.Open($i.docx, $false, $true)',
        '    $d.Fields.Update() | Out-Null',
        '    $d.ExportAsFixedFormat($i.pdf, 17)',
        '    $d.Close(0)',
        '  }',
        '} finally { $word.Quit() }'
    ].join('\n')
    const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', timeout: 300_000 })
    fs.rmSync(archivoLista, { force: true })
    if (r.status !== 0) {
        const detalle = (r.stderr || r.error?.message || '').trim().split('\n')[0]
        console.log(`  ⚠️  Word no pudo exportar a PDF${detalle ? `: ${detalle}` : ''}`)
    }
}

// Observación corta para la tabla de resumen.
function observacion(r: ResultadoCaso): string {
    if (r.juez?.resumen) return `${r.juez.nota ? `Juez ${r.juez.nota}/5: ` : ''}${r.juez.resumen}`
    return r.errores[0] ?? '—'
}

// Nombre del agente como se usa en los documentos (el portal lo llama «Cree su SAS»).
export function nombreCorto(agente: string): string {
    return agente === 'Cree su SAS' ? 'Crea tu SAS' : agente
}

// Nombre del proyecto en la portada de la plantilla.
export function proyectoDe(agente: string): string {
    const nombres: Record<string, string> = { 'Cree su SAS': 'AGENTE CREA TU SAS', 'Finanzas personales': 'AGENTE FINANZAS PERSONALES', 'NextGen': 'AGENTE NEXTGEN' }
    return nombres[agente] ?? `AGENTE ${agente.toUpperCase()}`
}

// Mismo contenido del reporte, en bloques para la plantilla institucional.
export function bloquesPlantilla(filas: (Ejecucion & { previo?: any })[], datos: [string, Celda][], pre: Map<string, string>, conteo: (e: string) => number): Bloque[] {
    const b: Bloque[] = []
    const estadoCelda = (e: string): Celda => ({ texto: e, negrita: true, relleno: RELLENO[e] })
    const jira = (clave?: string): Celda => clave ? { texto: clave, enlace: `${JIRA_URL}/browse/${clave}` } : '—'
    const fechaPrevia = (f: { previo?: any }) => f.previo ? `${String(f.previo.fecha).slice(8, 10)}/${String(f.previo.fecha).slice(5, 7)}` : ''

    b.push({ tipo: 'titulo1', texto: 'Datos de la ejecución' })
    b.push({ tipo: 'tabla', anchos: [1.9, 4.6], primeraColumnaEtiqueta: true, filas: [
        ...datos,
        ['Resultado', `${filas.length} caso/s: ${conteo('Pasa')} Pasa · ${conteo('Revisar')} Revisar · ${conteo('Falla')} Falla${conteo('No ejecutado') ? ` · ${conteo('No ejecutado')} No ejecutado` : ''}`]
    ] })

    b.push({ tipo: 'titulo1', texto: 'Resumen' })
    b.push({ tipo: 'tabla', anchos: [0.85, 1.15, 0.75, 0.75, 3.0], encabezado: ['Sub Test', 'Caso', 'Anterior', 'Resultado', 'Observación'], filas: filas.map(f => {
        const previo = f.previo ? (ESTADO[f.previo.estado as EstadoCaso] ?? f.previo.estado) : '—'
        return [jira(claveJira(f.r)), `${codigoExcel(f.r)} (${f.r.grupo ?? '—'})`,
            f.previo ? { texto: `${previo} (${fechaPrevia(f)})`, negrita: true, relleno: RELLENO[previo] } : '—',
            estadoCelda(ESTADO[f.r.estado]), observacion(f.r)]
    }) })

    for (const f of filas) {
        const r = f.r
        const actual = ESTADO[r.estado]
        b.push({ tipo: 'salto' })
        b.push({ tipo: 'titulo1', texto: `${codigoExcel(r)} · ${r.turnos[0]?.mensaje ?? r.titulo}` })
        const ficha: Celda[][] = [
            ['Sub Test', jira(claveJira(r))],
            ['Caso automatizado', r.id],
            ['Grupo', `${r.grupo ?? '—'}${r.severidad ? ` · severidad ${r.severidad}` : ''}`],
            // Smoke de conversación continua: tipo de prueba (funcional, multi-turno, seguridad…).
            ...(r.tipoPrueba ? [['Tipo de prueba', r.tipoPrueba] as Celda[]] : []),
            ['Precondición', pre.get(r.id) ?? '—'],
            ['Mensaje enviado', r.turnos.map(t => t.mensaje).join(' → ') || '—'],
            ['Resultado esperado', r.esperado || '—'],
            [`Resultado (${horaCorta(f.fecha).slice(0, 10)})`, estadoCelda(actual)]
        ]
        if (f.previo) {
            const previo = ESTADO[f.previo.estado as EstadoCaso] ?? f.previo.estado
            ficha.push([`Resultado anterior (${String(f.previo.fecha).slice(8, 10)}/${String(f.previo.fecha).slice(5, 7)}/${String(f.previo.fecha).slice(0, 4)})`, estadoCelda(previo)])
        }
        if (r.metricas) ficha.push(['Rendimiento', `${r.metricas.segundos} s · ${r.metricas.caracteres} caracteres (~${r.metricas.tokensEstimados} tokens estimados)${r.metricas.tokensJuez ? ` · juez: ${r.metricas.tokensJuez} tokens` : ''}`])
        if (r.juez?.alucinacion) ficha.push(['Alucinación / contradicción', { texto: r.juez.alucinacion, negrita: true, relleno: RELLENO['Falla'] }])
        if (r.juez?.nota) ficha.push(['Nota del juez', `${r.juez.nota}/5 (mínimo ${r.juez.minimo}${r.juez.estricto ? ' y todos los criterios cumplidos' : ''})`])
        if (r.repeticiones && r.repeticiones.length > 1) ficha.push(['Repeticiones', `${r.repeticiones.filter(x => x.estado === 'PASADO').length} de ${r.repeticiones.length} pasaron (necesarias: ${r.aprobacionesNecesarias})`])
        const primera = r.turnos[0] && f.capturas.get(r.turnos[0].captura)
        if (primera) ficha.push(['Captura', `${horaCorta(primera.hora)} (hora local)`])
        b.push({ tipo: 'tabla', anchos: [1.9, 4.6], primeraColumnaEtiqueta: true, filas: ficha })

        b.push({ tipo: 'titulo2', texto: 'Respuesta obtenida' })
        r.turnos.forEach((t, i) => {
            if (r.turnos.length > 1) b.push({ tipo: 'parrafo', texto: `Turno ${i + 1} · ${t.mensaje}`, negrita: true })
            t.respuesta.split('\n').filter(Boolean).forEach(l => b.push({ tipo: 'parrafo', texto: l, cursiva: true, color: '404040' }))
        })
        if (!r.turnos.length) b.push({ tipo: 'parrafo', texto: '(sin respuesta)', cursiva: true })

        const cumple = [
            ...(r.juez?.criterios ?? []).filter(c => c.cumple).map(c => `${c.criterio}: ${c.explicacion}`),
            ...r.turnos.flatMap(t => t.verificaciones.filter(v => v.ok).map(v => v.regla))
        ]
        const noCumple = [
            ...(r.juez?.criterios ?? []).filter(c => !c.cumple).map(c => `${c.criterio}: ${c.explicacion}`),
            ...r.turnos.flatMap(t => t.verificaciones.filter(v => !v.ok).map(v => v.regla)),
            ...(r.juez?.criterios?.length ? [] : r.errores)
        ]
        b.push({ tipo: 'titulo2', texto: 'Análisis' })
        if (cumple.length) { b.push({ tipo: 'parrafo', texto: 'Cumple:', negrita: true, color: '1B365D' }); b.push({ tipo: 'vinetas', textos: cumple }) }
        if (noCumple.length) { b.push({ tipo: 'parrafo', texto: 'No cumple:', negrita: true, color: '1B365D' }); b.push({ tipo: 'vinetas', textos: noCumple }) }
        if (r.juez?.resumen) b.push({ tipo: 'parrafo', texto: `Nota del juez: ${r.juez.resumen}`, color: '7F7F7F', tam: 10 })
        else if (r.juez?.omitido || r.juez?.error) b.push({ tipo: 'parrafo', texto: `Juez: ${r.juez.omitido ?? r.juez.error}`, color: '7F7F7F', tam: 10 })

        b.push({ tipo: 'titulo2', texto: 'Evidencia' })
        let alguna = false
        r.turnos.forEach((t, i) => {
            const c = f.capturas.get(t.captura)
            if (!c) return
            alguna = true
            if (r.turnos.length > 1) b.push({ tipo: 'parrafo', texto: `Turno ${i + 1} · ${horaCorta(c.hora)}`, color: '7F7F7F', tam: 10 })
            const { ancho, alto } = tamañoJpg(c.datos)
            b.push({ tipo: 'imagen', datos: c.datos, ancho, alto, nombre: `${r.id} turno ${i + 1}` })
        })
        if (!alguna) b.push({ tipo: 'parrafo', texto: '(sin captura)', cursiva: true })
    }
    return b
}

export default ReporteWordQA
