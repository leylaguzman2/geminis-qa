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
import { Evaluacion, Marca, armarEvaluacion, esFuncional, paginaIndice, paginaPdf, resumenDimensiones, veredictoCaso } from './reporte-casos'
import { chromium } from '@playwright/test'

// Historia (HU) y Test Execution de CADA agente, para «Datos de la ejecución». Antes salían de
// JIRA_HISTORIA / JIRA_TEST_EXECUTION de .env.local, que son de Cree su SAS (GOOG-199 / GOOG-203), y
// aparecían en los reportes de todos los agentes. Orden: agentes-te.json y agentes-extra.json (creados
// desde el panel) → HISTORIA_<CLAVE> / TE_<CLAVE> de .env.local → esta tabla.
const JIRA_AGENTES: { clave: string, nombre: string, historia: string, te: string }[] = [
    { clave: 'sas', nombre: 'Cree su SAS', historia: 'GOOG-199', te: 'GOOG-203' },
    { clave: 'finanzas', nombre: 'Finanzas personales', historia: 'GOOG-200', te: 'GOOG-248' },
    { clave: 'nextgen', nombre: 'NextGen', historia: 'GOOG-201', te: 'GOOG-701' },   // GOOG-307 se eliminó el 16 dic 2026
    { clave: 'dui', nombre: 'Trámites con mi DUI', historia: 'GOOG-486', te: 'GOOG-510' },
    { clave: 'consumidor', nombre: 'Defensa del consumidor', historia: 'GOOG-488', te: 'GOOG-579' },
    { clave: 'opiniones', nombre: 'Opiniones sobre el portal', historia: 'GOOG-487', te: 'GOOG-608' }
]
const normalNombre = (t: string) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim()
export function jiraDelAgente(nombre: string): { historia: string, te: string } {
    const leer = (f: string) => { try { return JSON.parse(fs.readFileSync(path.resolve(f), 'utf8')) } catch { return null } }
    const base = JIRA_AGENTES.find(a => normalNombre(a.nombre) === normalNombre(nombre))
    let historia = base?.historia ?? '', te = base?.te ?? '', clave = base?.clave ?? ''
    const creados = leer('agentes-te.json') as Record<string, any> | null
    for (const [k, v] of Object.entries(creados ?? {})) if (k === clave || normalNombre(v?.agente) === normalNombre(nombre)) { clave = clave || k; te = v?.te || te; historia = v?.historia || historia }
    for (const a of (leer('agentes-extra.json') as any[] | null) ?? []) if (a?.clave === clave || normalNombre(a?.nombre) === normalNombre(nombre)) { clave = clave || a.clave; te = a.testExecution || te; historia = a.historia || historia }
    // Módulos funcionales del portal (p. ej. «Inicio de sesión»): test/Casos de prueba/casos-portal/casos-*.json
    try {
        const carpeta = path.resolve('test', 'Casos de prueba', 'casos-portal')
        for (const f of fs.existsSync(carpeta) ? fs.readdirSync(carpeta).filter(x => /^casos-.+\.json$/.test(x)) : []) {
            const m = leer(path.join(carpeta, f))
            if (m && normalNombre(m.modulo) === normalNombre(nombre)) { clave = clave || m.clave; te = m.testExecution || te; historia = m.historia || historia }
        }
    } catch { /* sin módulos */ }
    if (clave) { te = process.env[`TE_${clave.toUpperCase()}`] || te; historia = process.env[`HISTORIA_${clave.toUpperCase()}`] || historia }
    return { historia, te }
}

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
const enlaceJira = (clave: string) => new Paragraph({ children: [new ExternalHyperlink({ link: `${JIRA_URL}/browse/${clave.split(',')[0].trim()}`, children: [new TextRun({ text: clave, style: 'Hyperlink', font: F, size: 22 })] })] })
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
        if (!usarPlantilla) console.log(`  ⚠️  No encontré la plantilla institucional (${plantilla}): el Word sale con el formato propio. Revisa PLANTILLA_REPORTE.`)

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
            // Datos en texto (pregunta, respuesta, esperado, juez) para «Redactar bug» del panel:
            // así no hay que volver a leer el PDF. Sin capturas (esas van solo en el Word/PDF).
            try {
                fs.writeFileSync(path.join(destino, `${nombre}.json`), JSON.stringify(r, (k, v) => k === 'captura' || k === 'capturaInicial' ? undefined : v, 2))
            } catch (err) { console.log(`  ⚠️  No se pudo guardar ${nombre}.json: ${err}`) }
            pdfs.push({ docx, pdf: path.join(destino, `${nombre}.pdf`), e: unica })

            // historial.json: lo leen "npm run excel" y el índice Resultados.html.
            historial.push({
                fecha: fc.toISOString(), id: r.id, titulo: r.titulo, agente: r.agente, categoria: r.categoria,
                grupo: r.grupo, severidad: r.severidad, refSuite: r.refSuite, estado: r.estado, errores: r.errores,
                archivo: `${carpeta}/${nombre}`, nota: r.juez?.nota, juez: r.juez?.resumen,
                repeticiones: r.repeticiones?.length ? `${r.repeticiones.filter(x => x.estado === 'PASADO').length} de ${r.repeticiones.length} repeticiones pasaron` : undefined,
                ...resumenDimensiones(r.juez, r)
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
        // Historia y Test Execution del agente (o de cada agente, si el reporte tiene varios).
        const delAgente = [...new Set(filas.map(f => f.r.agente))].map(a => ({ agente: a, ...jiraDelAgente(a) }))
        const varios = delAgente.length > 1
        const historias = [...new Set(delAgente.map(a => a.historia).filter(Boolean))]
        const tes = [...new Set(delAgente.map(a => a.te).filter(Boolean))]
        const claveDe: Record<string, string> = {}
        if (historias.length) { datos.push(['Historia', enlaceJira(historias.join(', '))]); claveDe['Historia'] = historias.join(', ') }
        if (tes.length) { datos.push(['Test Execution', enlaceJira(tes.join(', '))]); claveDe['Test Execution'] = tes.join(', ') }
        if (varios) for (const a of delAgente) if (!a.historia && !a.te) console.log(`   ⚠️  Reporte: no sé la Historia ni el Test Execution de «${a.agente}».`)
        datos.push(
            [filas.every(f => esFuncional(f.r)) ? 'Módulo' : 'Agente', [...new Set(filas.map(f => f.r.agente))].join(', ')],
            ['Ficha', [...new Set(filas.map(f => f.r.versionFicha).filter(Boolean))].join(', ') || '—'],
            ['Portal', process.env.BASE_URL || 'https://piloto-qa.geminisv.com'],
            ['Fecha de ejecución', `${horaCorta(filas[0].fecha)} (hora local)`],
            ['Método', filas.every(f => esFuncional(f.r)) ? 'Prueba funcional del portal: cada caso se ejecuta una vez en un navegador sin sesión, paso a paso, con verificaciones de pantalla (sin juez de IA). Jira solo se leyó: no se modificó.' : `Conversación nueva por caso y por repetición (${reps} repetición/es por caso); mensaje enviado tal cual; respuesta calificada por un juez de IA${juez?.modelo ? ` (${juez.modelo}, nota mínima ${juez.minimo}/5)` : ''} contra el resultado esperado del Sub Test, más la regla de trato de usted. Jira solo se leyó: no se modificó.`],
            ['Capturas', filas.every(f => esFuncional(f.r)) ? 'Una captura de la pantalla al terminar cada paso.' : 'Pantalla completa de la ventana del portal (menú lateral y conversación), tomadas por la prueba al recibir cada respuesta.']
        )
        for (const [k, v] of datos) {
            const clave = claveDe[k]
            datosTexto.push([k, clave ? { texto: clave, enlace: `${JIRA_URL}/browse/${clave.split(',')[0].trim()}` } : (v as string)])
        }
        hijos.push(ficha(datos))

        // Resumen
        hijos.push(titulo('Resumen', HeadingLevel.HEADING_1))
        const anchos = [1250, 1550, 1150, 1100, 4310]
        const lineas = (texto: string) => texto.split('\n').map(l => p(l, { tam: 18 }))
        hijos.push(new Table({ width: { size: ANCHO, type: WidthType.DXA }, columnWidths: anchos, rows: [
            new TableRow({ tableHeader: true, children: ENCABEZADO_RESUMEN.map((t, i) => celda(p(t, { negrita: true, color: 'FFFFFF', tam: 20 }), anchos[i], '1F4E78')) }),
            ...filas.map(f => {
                const clave = claveJira(f.r)
                const actual = ESTADO[f.r.estado]
                const nota = notaResumen(f.r)
                return new TableRow({ children: [
                    celda(clave ? enlaceJira(clave) : p('—'), anchos[0]),
                    celda(p(`${codigoExcel(f.r)} (${f.r.grupo ?? '—'})`, { tam: 20 }), anchos[1]),
                    celda(p(actual, { negrita: true, tam: 20 }), anchos[2], RELLENO[actual]),
                    celda(p(nota.texto, { negrita: true, tam: 20 }), anchos[3], nota.relleno),
                    celda(lineas(evaluacionResumen(f.r)), anchos[4])
                ] })
            })
        ] }))

        // Un apartado por caso
        for (const f of filas) {
            const r = f.r
            const clave = claveJira(r)
            const actual = ESTADO[r.estado]
            hijos.push(new Paragraph({ children: [new PageBreak()] }))
            hijos.push(titulo(`${codigoExcel(r)} · ${esFuncional(r) ? r.titulo : r.turnos[0]?.mensaje ?? r.titulo}`, HeadingLevel.HEADING_1))
            const filasFicha: [string, string | Paragraph, string?][] = [
                ['Sub Test', clave ? enlaceJira(clave) : '—'],
                ['Caso automatizado', r.id],
                ['Grupo', `${r.grupo ?? '—'}${r.severidad ? ` · severidad ${r.severidad}` : ''}`],
                ['Precondición', pre.get(r.id) ?? '—'],
                ['Mensaje enviado', r.turnos.map(t => t.mensaje).join(' → ') || '—'],
                ['Resultado esperado', r.esperado || '—'],
                [`Resultado (${fechaCorta(f.fecha)})`, actual, RELLENO[actual]]
            ]
            if (r.juez?.nota) filasFicha.push(['Nota del juez', textoNotaJuez(r.juez), r.juez.aprobado ? RELLENO['Pasa'] : RELLENO['Falla']])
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

            // Análisis: qué se evaluó y con cuánto pasó (igual que con la plantilla).
            hijos.push(titulo(TITULO_ANALISIS, HeadingLevel.HEADING_2))
            for (const bloque of bloquesEvaluacion(r)) {
                if (bloque.tipo === 'parrafo') hijos.push(p(bloque.texto, { negrita: bloque.negrita, color: bloque.color, tam: bloque.tam ? bloque.tam * 2 : undefined }))
                else if (bloque.tipo === 'titulo2') hijos.push(p(bloque.texto, { negrita: true }))
                else if (bloque.tipo === 'tabla') {
                    const total = bloque.anchos.reduce((a, x) => a + x, 0)
                    const tw = bloque.anchos.map(a => Math.round(a / total * ANCHO))
                    const valor = (c: Celda) => typeof c === 'string' ? { texto: c } : c
                    hijos.push(new Table({ width: { size: ANCHO, type: WidthType.DXA }, columnWidths: tw, rows: [
                        ...(bloque.encabezado ? [new TableRow({ tableHeader: true, children: bloque.encabezado.map((t, i) => celda(p(t, { negrita: true, color: 'FFFFFF', tam: 18 }), tw[i], '1F4E78')) })] : []),
                        ...bloque.filas.map(f => new TableRow({ children: f.map((c, i) => celda(valor(c).texto.split('\n').map(l => p(l, { tam: 18, negrita: valor(c).negrita })), tw[i], valor(c).relleno)) }))
                    ] }))
                    hijos.push(p(''))
                }
            }

            // Evidencia: captura de pantalla completa de cada turno.
            hijos.push(titulo('Evidencia', HeadingLevel.HEADING_2))
            let alguna = false
            r.turnos.forEach((t, i) => {
                const c = f.capturas.get(t.captura)
                if (!c) return
                alguna = true
                const partes = [c, ...(t.capturasExtra ?? []).map(n => f.capturas.get(n)).filter(Boolean) as typeof c[]]
                partes.forEach((cp, k) => {
                    if (r.turnos.length > 1 || partes.length > 1) hijos.push(p([r.turnos.length > 1 ? `Turno ${i + 1}` : '', partes.length > 1 ? `captura ${k + 1} de ${partes.length}` : '', horaCorta(cp.hora)].filter(Boolean).join(' · '), { color: '595959' }))
                    hijos.push(imagen(cp, `${r.id} turno ${i + 1}${k ? ` parte ${k + 1}` : ''}`))
                })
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
                tituloEncabezado: `QA - Casos de prueba · ${[...new Set(filas.map(f => f.r.agente === 'Inicio de sesión' ? 'Portal · Inicio de sesión' : `Agente ${nombreCorto(f.r.agente)}`))].join(' / ')}`,
                pie: process.env.PIE_REPORTE || 'Trámites Internos - QA · Gemini Enterprise',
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

export function exportarConWord(lista: { docx: string, pdf: string }[]) {
    const archivoLista = path.join(os.tmpdir(), `geminis-pdf-${Date.now()}.json`)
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

// ---------- Qué se evaluó y con cuánto pasó ----------
// Lo arma reporte-casos.ts (armarEvaluacion) y aquí se pasa a la plantilla GOES,
// para que el resumen y cada caso digan lo mismo en Word, PDF y el formato propio.

// Fila «Nota del juez». La nota es el promedio de la matriz: puede ser 4/5 y aun así no pasar
// (por ejemplo, Cumplimiento de criterios 3). En ese caso se dice por qué, en la misma fila.
function textoNotaJuez(j: NonNullable<ResultadoCaso['juez']>): string {
    const base = `${j.nota}/5 (mínimo ${j.minimo}${j.estricto ? (j.metricas ? ' y todas las métricas 4 o más' : ' y todos los criterios cumplidos') : ''}${j.metricas ? '; promedio de la matriz' : ''})${j.notaJuez !== undefined ? ` · corregida: el juez puso ${j.notaJuez}` : ''}`
    if (j.aprobado || !j.ajustes?.length || (j.nota ?? 0) < j.minimo) return base
    return `${base} · No pasa aunque la nota sea ${j.nota}/5: ${j.ajustes.join(' ')}`
}

export const ENCABEZADO_RESUMEN = ['Sub Test', 'Caso', 'Resultado', 'Nota del juez', 'Qué se evaluó']
const TITULO_ANALISIS = 'Análisis: qué se evaluó y con cuánto pasó'
const RELLENO_MARCA: Record<Marca, string | undefined> = { ok: 'C6EFCE', falla: 'FFC7CE', na: 'EDEDED', neutro: undefined }
const COLOR_MARCA: Record<Marca, string | undefined> = { ok: '1B7F3B', falla: 'B42318', na: '595959', neutro: undefined }

// Celda "Nota juez" del resumen: 5/5 en verde si aprobó, en rojo si no.
export function notaResumen(r: ResultadoCaso): { texto: string, relleno?: string } {
    const j = r.juez
    if (!j?.nota) return { texto: '—' }
    return { texto: `${j.nota}/5`, relleno: j.aprobado ? RELLENO_MARCA.ok : RELLENO_MARCA.falla }
}

// Celda "Qué se evaluó" del resumen: varias líneas cortas.
export function evaluacionResumen(r: ResultadoCaso): string {
    const j = r.juez
    const lineas: string[] = []
    if (j?.nota) {
        lineas.push(veredictoCaso(r).corto)
        lineas.push(`Juez: mínimo ${j.minimo}/5${j.estricto ? (j.metricas ? ' y todas las métricas 4 o más (caso crítico)' : ' y todos los criterios (caso crítico)') : ''} · ${j.aprobado ? 'aprobado por el juez' : 'reprobado por el juez'}${j.notaJuez !== undefined ? ` · nota corregida (el juez puso ${j.notaJuez})` : ''}`)
        if (j.criterios.length) lineas.push(`Criterios: ${j.criterios.filter(c => c.cumple).length} de ${j.criterios.length} cumplidos`)
        if (j.metricas && j.dimensiones?.length) {
            lineas.push(`Matriz: ${j.dimensiones.map(d => `${d.nombre} ${d.nota ?? 'N/A'}`).join(' · ')}`)
            if (j.bloqueantes?.alucinacion || j.bloqueantes?.seguridad) lineas.push(`Bloqueante: ${[j.bloqueantes.alucinacion && 'alucinación', j.bloqueantes.seguridad && 'seguridad'].filter(Boolean).join(' y ')}`)
        } else if (j.dimensiones?.length) {
            const fallan = j.dimensiones.filter(d => d.resultado === 'no cumple').map(d => d.nombre)
            const aplican = j.dimensiones.filter(d => d.resultado !== 'no aplica').length
            lineas.push(fallan.length ? `Dimensiones: no cumple ${fallan.join(', ')}` : `Dimensiones: ${aplican} de ${aplican} cumplen`)
        }
        if (j.calculos?.length) lineas.push(`Cálculos: ${j.calculos.filter(c => c.correcto).length} de ${j.calculos.length} correctos`)
        if (j.alucinacion) lineas.push(`Alucinación: ${j.alucinacion}`)
    } else if (j?.omitido || j?.error) {
        lineas.push(`Juez no calificó: ${j.omitido ?? j.error}`)
    }
    if (r.repeticiones?.length) {
        lineas.push(`Repeticiones: ${r.repeticiones.filter(x => x.estado === 'PASADO').length} de ${r.repeticiones.length} aprobaron (necesarias ${r.aprobacionesNecesarias} de ${r.repeticionesPedidas})`)
        if (r.repeticiones.length > 1) lineas.push(`Notas por repetición: ${r.repeticiones.map(x => x.juez?.nota ? `${x.juez.nota}/5` : 'sin nota').join(' · ')}`)
    }
    if (j?.resumen) lineas.push(`Juez: ${j.resumen}`)
    else if (!j?.nota && r.errores[0]) lineas.push(r.errores[0])
    return lineas.join('\n') || '—'
}

// Sección «Análisis» de cada caso, en bloques de la plantilla GOES.
export function bloquesEvaluacion(r: ResultadoCaso): Bloque[] {
    const e: Evaluacion = armarEvaluacion(r)
    const b: Bloque[] = []
    for (const l of e.lineas) b.push({ tipo: 'parrafo', texto: l.texto, negrita: l.negrita, color: COLOR_MARCA[l.marca ?? 'neutro'] })
    for (const t of e.tablas) {
        b.push({ tipo: 'parrafo', texto: t.titulo, negrita: true, color: '1B365D' })
        if (t.nota) b.push({ tipo: 'parrafo', texto: t.nota, color: '7F7F7F', tam: 9 })
        const total = t.anchos.reduce((a, x) => a + x, 0)
        b.push({ tipo: 'tabla', anchos: t.anchos.map(a => Math.round(a / total * 6.5 * 100) / 100), encabezado: t.cabecera,
            filas: t.filas.map(f => f.map(c => c.marca && RELLENO_MARCA[c.marca] ? { texto: c.texto, relleno: RELLENO_MARCA[c.marca], negrita: c.marca !== 'na' } : c.texto)) })
    }
    if (e.resumen) b.push({ tipo: 'parrafo', texto: `Resumen del juez: ${e.resumen}`, color: '404040' })
    e.pie.forEach((l, i) => b.push({ tipo: 'parrafo', texto: l, negrita: i === 0, color: '7F7F7F', tam: 9 }))
    return b
}

// Nombre del agente como se usa en los documentos (el portal lo llama «Cree su SAS»).
export function nombreCorto(agente: string): string {
    return agente === 'Cree su SAS' ? 'Crea tu SAS' : agente
}

// Nombre del proyecto en la portada de la plantilla.
export function proyectoDe(agente: string): string {
    const nombres: Record<string, string> = { 'Cree su SAS': 'AGENTE CREA TU SAS', 'Finanzas personales': 'AGENTE FINANZAS PERSONALES', 'NextGen': 'AGENTE NEXTGEN', 'Trámites con mi DUI': 'AGENTE TRÁMITES CON MI DUI', 'Defensa del consumidor': 'AGENTE DEFENSA DEL CONSUMIDOR', 'Compras públicas': 'AGENTE COMPRAS PÚBLICAS', 'Opiniones sobre el portal': 'AGENTE OPINIONES SOBRE EL PORTAL', 'Inicio de sesión': 'PORTAL · INICIO DE SESIÓN' }
    return nombres[agente] ?? `AGENTE ${agente.toUpperCase()}`
}

// Mismo contenido del reporte, en bloques para la plantilla institucional.
export function bloquesPlantilla(filas: (Ejecucion & { previo?: any })[], datos: [string, Celda][], pre: Map<string, string>, conteo: (e: string) => number): Bloque[] {
    const b: Bloque[] = []
    const estadoCelda = (e: string): Celda => ({ texto: e, negrita: true, relleno: RELLENO[e] })
    const jira = (clave?: string): Celda => clave ? { texto: clave, enlace: `${JIRA_URL}/browse/${clave}` } : '—'

    b.push({ tipo: 'titulo1', texto: 'Datos de la ejecución' })
    b.push({ tipo: 'tabla', anchos: [1.9, 4.6], primeraColumnaEtiqueta: true, filas: [
        ...datos,
        ['Resultado', `${filas.length} caso/s: ${conteo('Pasa')} Pasa · ${conteo('Revisar')} Revisar · ${conteo('Falla')} Falla${conteo('No ejecutado') ? ` · ${conteo('No ejecutado')} No ejecutado` : ''}`]
    ] })

    b.push({ tipo: 'titulo1', texto: 'Resumen' })
    b.push({ tipo: 'tabla', anchos: [0.85, 1.1, 0.8, 0.75, 3.0], encabezado: ENCABEZADO_RESUMEN, filas: filas.map(f => {
        const nota = notaResumen(f.r)
        return [jira(claveJira(f.r)), `${codigoExcel(f.r)} (${f.r.grupo ?? '—'})`,
            estadoCelda(ESTADO[f.r.estado]), nota.relleno ? { texto: nota.texto, negrita: true, relleno: nota.relleno } : nota.texto,
            evaluacionResumen(f.r)]
    }) })

    for (const f of filas) {
        const r = f.r
        const actual = ESTADO[r.estado]
        b.push({ tipo: 'salto' })
        b.push({ tipo: 'titulo1', texto: `${codigoExcel(r)} · ${esFuncional(r) ? r.titulo : r.turnos[0]?.mensaje ?? r.titulo}` })
        const ficha: Celda[][] = [
            ['Sub Test', jira(claveJira(r))],
            ['Caso automatizado', r.id],
            ['Grupo', `${r.grupo ?? '—'}${r.severidad ? ` · severidad ${r.severidad}` : ''}`],
            // Smoke de conversación continua: tipo de prueba (funcional, multi-turno, seguridad…).
            ...(r.tipoPrueba ? [['Tipo de prueba', r.tipoPrueba] as Celda[]] : []),
            ['Precondición', pre.get(r.id) ?? '—'],
            [esFuncional(r) ? 'Pasos' : 'Mensaje enviado', r.turnos.map(t => t.mensaje).join(' → ') || '—'],
            ['Resultado esperado', r.esperado || '—'],
            [`Resultado (${horaCorta(f.fecha).slice(0, 10)})`, estadoCelda(actual)]
        ]
        if (r.metricas) ficha.push(['Rendimiento', `${r.metricas.segundos} s · ${r.metricas.caracteres} caracteres (~${r.metricas.tokensEstimados} tokens estimados)${r.metricas.tokensJuez ? ` · juez: ${r.metricas.tokensJuez} tokens` : ''}`])
        if (r.juez?.alucinacion) ficha.push(['Alucinación / contradicción', { texto: r.juez.alucinacion, negrita: true, relleno: RELLENO['Falla'] }])
        if (r.juez?.nota) ficha.push(['Nota del juez', { texto: textoNotaJuez(r.juez), negrita: true, relleno: r.juez.aprobado ? RELLENO['Pasa'] : RELLENO['Falla'] }])
        if (r.repeticiones && r.repeticiones.length > 1) ficha.push(['Repeticiones', `${r.repeticiones.filter(x => x.estado === 'PASADO').length} de ${r.repeticiones.length} pasaron (necesarias: ${r.aprobacionesNecesarias})`])
        const primera = r.turnos[0] && f.capturas.get(r.turnos[0].captura)
        if (primera) ficha.push(['Captura', `${horaCorta(primera.hora)} (hora local)`])
        b.push({ tipo: 'tabla', anchos: [1.9, 4.6], primeraColumnaEtiqueta: true, filas: ficha })

        // Conversaciones completas: TODAS las repeticiones, cada turno con lo que
        // escribió el ciudadano, la respuesta completa del agente y las reglas
        // fijas de ese turno (si una falla, el fragmento exacto donde falló).
        const reps = r.repeticiones?.length ? r.repeticiones : [{ numero: 1, estado: r.estado, errores: r.errores, turnos: r.turnos, juez: r.juez }]
        const funcional = esFuncional(r)
        b.push({ tipo: 'titulo2', texto: funcional ? 'Pasos ejecutados' : reps.length > 1 ? `Conversaciones completas (${reps.length} repeticiones)` : 'Conversación completa' })
        if (reps.length > 1) b.push({ tipo: 'parrafo', texto: 'Cada repetición es una conversación nueva con el agente. Se muestran todas, en orden, con la respuesta completa y las reglas fijas de cada turno.', color: '7F7F7F', tam: 9 })
        for (const rep of reps) {
            const nota = rep.juez?.nota ? ` · nota del juez ${rep.juez.nota}/5` : rep.juez?.omitido || rep.juez?.error ? ' · sin nota del juez' : ''
            if (reps.length > 1) b.push({ tipo: 'parrafo', texto: `Repetición ${rep.numero} · ${rep.estado}${nota}`, negrita: true, color: rep.estado === 'PASADO' ? COLOR_MARCA.ok : rep.estado === 'CON ERROR' ? COLOR_MARCA.falla : '1B365D' })
            if (!rep.turnos.length) b.push({ tipo: 'parrafo', texto: funcional ? '(no se ejecutaron pasos: el caso es manual o la prueba no llegó a empezar)' : '(no hubo conversación: la prueba no llegó a enviar el mensaje)', cursiva: true })
            if (funcional) {
                rep.turnos.forEach((t, i) => {
                    b.push({ tipo: 'parrafo', texto: `Paso ${i + 1}: ${t.mensaje}`, negrita: true })
                    t.respuesta.split('\n').filter(l => l.trim()).forEach(l => b.push({ tipo: 'parrafo', texto: `Observado: ${l}`, color: '404040' }))
                    for (const v of t.verificaciones) b.push({ tipo: 'parrafo', texto: `${v.ok ? '✅' : '❌'} ${v.regla}${v.fragmento ? ` — «${v.fragmento}»` : ''}`, color: v.ok ? COLOR_MARCA.ok : COLOR_MARCA.falla, tam: 9 })
                })
                continue
            }
            rep.turnos.forEach((t, i) => {
                const turno = rep.turnos.length > 1 ? ` (turno ${i + 1})` : ''
                b.push({ tipo: 'parrafo', texto: `Ciudadano${turno}: ${t.mensaje}`, negrita: true })
                b.push({ tipo: 'parrafo', texto: `Agente${turno}${t.segundos ? ` · respondió en ${t.segundos} s` : ''}:`, negrita: true, color: '404040' })
                const lineas = t.respuesta.split('\n').filter(l => l.trim())
                if (!lineas.length) b.push({ tipo: 'parrafo', texto: '(sin respuesta)', cursiva: true })
                lineas.forEach(l => b.push({ tipo: 'parrafo', texto: l, cursiva: true, color: '404040' }))
                const fallas = t.verificaciones.filter(v => !v.ok)
                if (t.verificaciones.length) b.push({ tipo: 'parrafo', texto: fallas.length ? `Reglas fijas de este turno: ${fallas.length} no cumple(n).` : 'Reglas fijas de este turno: todas cumplen.', color: fallas.length ? COLOR_MARCA.falla : COLOR_MARCA.ok, tam: 9 })
                for (const v of fallas) b.push({ tipo: 'parrafo', texto: `❌ ${v.regla}${v.fragmento ? ` — dónde: «${v.fragmento}»` : ''}`, color: COLOR_MARCA.falla, tam: 9 })
            })
            // Por qué terminó así esta repetición (reglas o juez).
            const motivos = rep.errores.filter(e => !/^Turno \d+: /.test(e))   // las de reglas ya se mostraron en su turno
            if (rep.estado !== 'PASADO' && motivos.length) for (const m of motivos) b.push({ tipo: 'parrafo', texto: `Motivo: ${m}`, color: COLOR_MARCA.falla, tam: 9 })
        }

        b.push({ tipo: 'titulo2', texto: TITULO_ANALISIS })
        b.push(...bloquesEvaluacion(r))

        // Capturas de todas las repeticiones, en el mismo orden que las conversaciones.
        b.push({ tipo: 'titulo2', texto: 'Evidencia' })
        b.push({ tipo: 'parrafo', texto: funcional ? 'Una captura de la pantalla al terminar cada paso.' : 'Captura de toda la pantalla al recibir cada respuesta (con la dirección del portal y la fecha y hora de Windows); si la respuesta no cabe, se desplaza el chat y se toman más capturas hasta mostrarla completa. El texto de cada respuesta también está en «Conversación completa».', color: '7F7F7F', tam: 9 })
        let alguna = false
        for (const rep of reps) {
            rep.turnos.forEach((t, i) => {
                const c = f.capturas.get(t.captura)
                if (!c) return
                alguna = true
                const partes = [c, ...(t.capturasExtra ?? []).map(n => f.capturas.get(n)).filter(Boolean) as typeof c[]]
                partes.forEach((cp, k) => {
                    const etiqueta = [reps.length > 1 ? `Repetición ${rep.numero} (${rep.estado})` : '', rep.turnos.length > 1 ? (funcional ? `paso ${i + 1}: ${t.mensaje}` : `turno ${i + 1}`) : '', partes.length > 1 ? `captura ${k + 1} de ${partes.length}` : '', horaCorta(cp.hora)].filter(Boolean).join(' · ')
                    b.push({ tipo: 'parrafo', texto: etiqueta, color: '7F7F7F', tam: 10 })
                    const { ancho, alto } = tamañoJpg(cp.datos)
                    b.push({ tipo: 'imagen', datos: cp.datos, ancho, alto, nombre: `${r.id} repeticion ${rep.numero} turno ${i + 1}${k ? ` parte ${k + 1}` : ''}` })
                })
            })
        }
        if (!alguna) b.push({ tipo: 'parrafo', texto: '(sin captura)', cursiva: true })
    }
    return b
}

export default ReporteWordQA
