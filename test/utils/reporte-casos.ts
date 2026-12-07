import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter'
import { chromium } from '@playwright/test'
import { AlignmentType, Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from 'docx'
import fs from 'fs'
import path from 'path'
import { CalificacionJuez, EstadoCaso, ResultadoCaso } from '../Casos de prueba/tipos'

// Reporte propio de Playwright: documenta cada caso ejecutado en
// RESULTADOS_DIR (.env.local; por defecto "resultados/"), una carpeta por
// ejecución con SOLO dos archivos y las capturas incrustadas (sin imágenes sueltas):
//   <fecha hora> · <ID> · <ESTADO>/
//       <ID> · <ESTADO>.docx   ← evidencia en Word
//       <ID> · <ESTADO>.pdf    ← la misma evidencia en PDF
//   Resultados.html + historial.json  ← índice de todas las ejecuciones
// Es un reporter (y no código dentro de la prueba) porque también se entera de
// los casos que NO llegaron a correr (por ejemplo, si falló el inicio de
// sesión), y esos deben quedar documentados como NO REPRODUCIDO.
const CARPETA = path.resolve(process.env.RESULTADOS_DIR || 'resultados')
const HISTORIAL = path.join(CARPETA, 'historial.json')
const TITULO_CASO = /^([A-Z]+-[A-Z]+-\d+) · (.+?) · (.+?) · (.+)$/

const EMOJI: Record<EstadoCaso, string> = { 'PASADO': '✅', 'CON ERROR': '❌', 'NO EVALUADO': '🔍', 'NO REPRODUCIDO': '⚠️' }
const COLOR: Record<EstadoCaso, string> = { 'PASADO': '1b7f3b', 'CON ERROR': 'b42318', 'NO EVALUADO': '6941c6', 'NO REPRODUCIDO': 'b54708' }

interface Ejecucion { resultado: ResultadoCaso, fecha: Date, capturas: Map<string, Buffer> }
interface EntradaHistorial { fecha: string, id: string, titulo: string, agente: string, categoria: string, grupo?: string, severidad?: string, refSuite?: string, estado: EstadoCaso, errores: string[], archivo: string, nota?: number, repeticiones?: string, juez?: string }

// Una línea que resume al juez, igual en Word, PDF e índice.
function lineaJuez(j: CalificacionJuez): string {
    if (j.omitido) return `⏭️ No participó: ${j.omitido}`
    if (j.error) return `⚠️ ${j.error}`
    return `${j.aprobado ? '✅' : '❌'} Nota ${j.nota}/5 (mínimo para aprobar: ${j.minimo}${j.estricto ? ' y todos los criterios cumplidos' : ''}) · ${j.aprobado ? 'APROBADO' : 'REPROBADO'}`
}

// Datos de trazabilidad del caso, iguales en Word y PDF.
function lineaTrazabilidad(r: ResultadoCaso): string {
    return [r.grupo && `Grupo: ${r.grupo}`, r.severidad && `Severidad: ${r.severidad}`, r.refSuite && `Origen: ${r.refSuite}`, r.versionFicha && `Ficha: ${r.versionFicha}`]
        .filter(Boolean).join(' · ')
}

// "2 de 3 pasadas (necesarias: 2)": resumen de las repeticiones.
function lineaRepeticiones(r: ResultadoCaso): string {
    if (!r.repeticiones?.length) return ''
    const pasadas = r.repeticiones.filter(x => x.estado === 'PASADO').length
    return `${pasadas} de ${r.repeticiones.length} repeticiones ejecutadas pasaron (pedidas: ${r.repeticionesPedidas}, necesarias: ${r.aprobacionesNecesarias})`
}

const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const sinColores = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '')
const dos = (n: number) => String(n).padStart(2, '0')

class ReporteCasos implements Reporter {
    private ejecuciones: Ejecucion[] = []

    // Aquí solo se juntan los datos; el Word y el PDF se arman en onEnd
    // (generarlos es asíncrono y onTestEnd no espera promesas).
    onTestEnd(test: TestCase, result: TestResult) {
        const m = test.title.match(TITULO_CASO)
        if (!m) return   // no es un caso (auth, exploración)

        const adjunto = result.attachments.find(a => a.name === 'resultado')
        const r: ResultadoCaso = adjunto?.body
            ? JSON.parse(adjunto.body.toString())
            : { id: m[1], agente: m[2], categoria: m[3], titulo: m[4], esperado: '', estado: 'NO REPRODUCIDO', errores: [], turnos: [] }

        // Casos que no llegaron a correr o se cortaron sin dejar su resultado.
        if (!adjunto) {
            r.errores.push(result.status === 'skipped'
                ? 'No se ejecutó: falló un paso previo (por lo general el inicio de sesión).'
                : result.status === 'timedOut'
                    ? 'Se agotó el tiempo máximo de la prueba.'
                    : `Falló antes de empezar: ${sinColores(result.error?.message ?? 'error desconocido').split('\n')[0]}`)
        }
        // El estado lo decide la prueba (repeticiones, reglas y juez) y viene en
        // el adjunto; aquí ya no se fuerza PASADO, porque un caso NO EVALUADO
        // o NO REPRODUCIDO por dato vencido no debe aparecer como aprobado.

        // Las capturas se leen a memoria: van incrustadas, no se copian como archivos.
        const capturas = new Map<string, Buffer>()
        for (const a of result.attachments.filter(a => a.name.startsWith('captura:') && a.path)) {
            if (fs.existsSync(a.path!)) capturas.set(a.name.replace('captura:', ''), fs.readFileSync(a.path!))
        }
        this.ejecuciones.push({ resultado: r, fecha: new Date(), capturas })
    }

    async onEnd() {
        if (!this.ejecuciones.length) return
        fs.mkdirSync(CARPETA, { recursive: true })
        const historial: EntradaHistorial[] = fs.existsSync(HISTORIAL) ? JSON.parse(fs.readFileSync(HISTORIAL, 'utf8')) : []
        const navegador = await chromium.launch({ channel: 'chrome' })

        console.log('\n📁 Evidencia de los casos:')
        for (const e of this.ejecuciones) {
            const r = e.resultado
            const f = e.fecha
            const carpeta = `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())} ${dos(f.getHours())}.${dos(f.getMinutes())}.${dos(f.getSeconds())} · ${r.id} · ${r.estado}`
            const nombre = `${r.id} · ${r.estado}`
            const destino = path.join(CARPETA, carpeta)
            fs.mkdirSync(destino, { recursive: true })

            fs.writeFileSync(path.join(destino, `${nombre}.docx`), await documentoWord(e))
            const pagina = await navegador.newPage()
            await pagina.setContent(paginaPdf(e), { waitUntil: 'load' })
            await pagina.pdf({ path: path.join(destino, `${nombre}.pdf`), format: 'A4', printBackground: true,
                margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' } })
            await pagina.close()

            // "archivo" es la ruta relativa sin extensión: el índice le suma .pdf / .docx.
            historial.push({ fecha: f.toISOString(), id: r.id, titulo: r.titulo, agente: r.agente, categoria: r.categoria, grupo: r.grupo, severidad: r.severidad, refSuite: r.refSuite, estado: r.estado, errores: r.errores, archivo: `${carpeta}/${nombre}`, nota: r.juez?.nota, repeticiones: lineaRepeticiones(r), juez: r.juez?.resumen })
            console.log(`  ${EMOJI[r.estado]} ${r.id} → ${r.estado}${r.errores.length ? `: ${r.errores.join(' | ')}` : ''}`)
            console.log(`     📂 ${destino}`)
        }
        await navegador.close()

        fs.writeFileSync(HISTORIAL, JSON.stringify(historial, null, 2))
        fs.writeFileSync(path.join(CARPETA, 'Resultados.html'), paginaIndice(historial))
        console.log(`  📊 Índice de todas las ejecuciones: ${path.join(CARPETA, 'Resultados.html')}`)
    }

    printsToStdio() { return false }
}

// Ancho y alto de un JPG (marcador SOF), para incrustarlo en Word sin deformarlo.
function medidasJpg(img: Buffer): { ancho: number, alto: number } {
    let i = 2
    while (i < img.length) {
        const marcador = img[i + 1]
        const largo = img.readUInt16BE(i + 2)
        if (marcador >= 0xc0 && marcador <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marcador)) {
            return { alto: img.readUInt16BE(i + 5), ancho: img.readUInt16BE(i + 7) }
        }
        i += 2 + largo
    }
    return { ancho: 1366, alto: 633 }
}

function imagenWord(img: Buffer): Paragraph {
    const { ancho, alto } = medidasJpg(img)
    const anchoPagina = 620   // px que caben entre márgenes en A4
    return new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 200 },
        children: [new ImageRun({ type: 'jpg', data: img, transformation: { width: anchoPagina, height: Math.round(alto * anchoPagina / ancho) } })]
    })
}

async function documentoWord({ resultado: r, fecha, capturas }: Ejecucion): Promise<Buffer> {
    const p = (texto: string, opciones: { negrita?: boolean, color?: string, tam?: number } = {}) =>
        new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: texto, bold: opciones.negrita, color: opciones.color, size: opciones.tam })] })
    const hijos: Paragraph[] = [
        new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(`${r.id} · ${r.titulo}`)] }),
        p(`${r.agente} · ${r.categoria} · ejecutado el ${fecha.toLocaleString('es-SV')}`, { color: '5a6573' }),
        p(lineaTrazabilidad(r), { color: '5a6573' }),
        p(`Estado final: ${EMOJI[r.estado]} ${r.estado}`, { negrita: true, color: COLOR[r.estado], tam: 28 })
    ]
    if (r.repeticiones?.length) {
        hijos.push(p(`🔁 ${lineaRepeticiones(r)}`, { negrita: true }))
        r.repeticiones.forEach(x => hijos.push(new Paragraph({ bullet: { level: 0 }, children: [
            new TextRun({ text: `Repetición ${x.numero}: ${EMOJI[x.estado]} ${x.estado}`, bold: true, color: COLOR[x.estado] }),
            new TextRun(x.juez?.nota ? ` · juez ${x.juez.nota}/5` : '')] })))
    }
    if (r.errores.length) {
        hijos.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(r.estado === 'NO REPRODUCIDO' ? 'Por qué no se reprodujo' : r.estado === 'NO EVALUADO' ? 'Por qué no se pudo evaluar' : 'Errores encontrados')] }))
        r.errores.forEach(e => hijos.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun({ text: e, color: COLOR['CON ERROR'] })] })))
    }
    hijos.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('Qué se espera del agente')] }), p(r.esperado || '—'))

    // Va antes de la conversación: es lo primero que se quiere saber del caso.
    if (r.juez) {
        const j = r.juez
        hijos.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('⚖️ Calificación del juez')] }))
        hijos.push(p(lineaJuez(j), { negrita: true, color: j.nota ? COLOR[j.aprobado ? 'PASADO' : 'CON ERROR'] : COLOR['NO REPRODUCIDO'] }))
        j.criterios.forEach(c => hijos.push(new Paragraph({ bullet: { level: 0 }, children: [
            new TextRun({ text: `${c.cumple ? '✅' : '❌'} ${c.criterio}: `, bold: true, color: c.cumple ? COLOR['PASADO'] : COLOR['CON ERROR'] }),
            new TextRun(c.explicacion)] })))
        if (j.resumen) hijos.push(p(`📝 ${j.resumen}`))
        if (j.modelo && j.nota) hijos.push(p(`Juez: ${j.modelo} (Groq)`, { color: '5a6573', tam: 18 }))
    }

    if (r.capturaInicial && capturas.has(r.capturaInicial)) {
        hijos.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('Chat abierto')] }), imagenWord(capturas.get(r.capturaInicial)!))
    }
    if (r.turnos.length) hijos.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('Conversación')] }))
    r.turnos.forEach((t, i) => {
        hijos.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(`Turno ${i + 1} · respondió en ${t.segundos} s`)] }))
        hijos.push(p(`👤 Usuario: ${t.mensaje}`, { negrita: true }))
        hijos.push(p('🤖 Agente:', { negrita: true }))
        t.respuesta.split('\n').forEach(l => hijos.push(p(l)))
        t.verificaciones.forEach(v => hijos.push(new Paragraph({ bullet: { level: 0 }, children: [
            new TextRun({ text: `${v.ok ? '✅' : '❌'} ${v.regla}`, color: v.ok ? COLOR['PASADO'] : COLOR['CON ERROR'] })] })))
        if (capturas.has(t.captura)) hijos.push(imagenWord(capturas.get(t.captura)!))
    })

    const documento = new Document({
        creator: 'Geminys QA',
        title: `${r.id} · ${r.estado}`,
        styles: { default: { document: { run: { font: 'Segoe UI', size: 21 } } } },
        sections: [{ children: hijos }]
    })
    return Packer.toBuffer(documento)
}

const ESTILOS = `
    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 13px; line-height: 1.5; color: #1f2933; background: #fff; max-width: 1000px; margin: 0 auto; padding: 16px }
    h1 { color: #0b3d91; font-size: 21px; margin: 0 0 4px } h2 { color: #0b3d91; font-size: 16px; margin-top: 22px; break-after: avoid }
    table { border-collapse: collapse; width: 100% } th, td { border: 1px solid #c8d1dc; padding: 6px 8px; text-align: left; vertical-align: top } th { background: #e8eef7 }
    .estado { display: inline-block; color: #fff; font-weight: 600; padding: 3px 12px; border-radius: 14px }
    .turno { border: 1px solid #c8d1dc; border-radius: 8px; padding: 10px 14px; margin: 12px 0; break-inside: avoid }
    .usuario { background: #f4f6f9; padding: 6px 10px; border-radius: 6px } .agente { white-space: pre-wrap; padding: 6px 10px; border-left: 3px solid #0b3d91 }
    img { width: 100%; border: 1px solid #c8d1dc; border-radius: 6px; margin-top: 6px }
    .errores { background: #fef3f2; border: 1px solid #fecdca; border-radius: 8px; padding: 6px 14px } .meta { color: #5a6573 } a { color: #0b3d91 }
`
const insignia = (e: EstadoCaso) => `<span class="estado" style="background:#${COLOR[e]}">${EMOJI[e]} ${e}</span>`

// HTML que Chrome imprime a PDF; las capturas van como data URI (incrustadas).
export function paginaPdf({ resultado: r, fecha, capturas }: Ejecucion): string {
    const img = (nombre?: string) => nombre && capturas.has(nombre)
        ? `<img src="data:image/jpeg;base64,${capturas.get(nombre)!.toString('base64')}">` : ''
    const errores = r.errores.length
        ? `<div class="errores"><strong>${r.estado === 'NO REPRODUCIDO' ? 'Por qué no se reprodujo' : r.estado === 'NO EVALUADO' ? 'Por qué no se pudo evaluar' : 'Errores encontrados'}:</strong><ul>${r.errores.map(e => `<li>${html(e)}</li>`).join('')}</ul></div>` : ''
    const turnos = r.turnos.map((t, i) => `<div class="turno">
        <strong>Turno ${i + 1}</strong> <span class="meta">· respondió en ${t.segundos} s</span>
        <p class="usuario">👤 ${html(t.mensaje)}</p><div class="agente">🤖 ${html(t.respuesta)}</div>
        ${t.verificaciones.length ? `<ul>${t.verificaciones.map(v => `<li>${v.ok ? '✅' : '❌'} <code>${html(v.regla)}</code></li>`).join('')}</ul>` : ''}
        ${img(t.captura)}</div>`).join('')
    const repeticiones = r.repeticiones?.length ? `<p><strong>🔁 ${html(lineaRepeticiones(r))}</strong></p>
        <table><tr><th>Repetición</th><th>Estado</th><th>Juez</th><th>Errores</th></tr>${r.repeticiones.map(x => `<tr><td>${x.numero}</td><td>${insignia(x.estado)}</td><td>${x.juez?.nota ? `${x.juez.nota}/5` : '—'}</td><td>${x.errores.map(e => html(e)).join('<br>') || '—'}</td></tr>`).join('')}</table>
        <p class="meta">La conversación de abajo es la primera repetición que falló o, si todas pasaron, la primera.</p>` : ''
    const j = r.juez
    const colorJuez = j?.nota ? COLOR[j.aprobado ? 'PASADO' : 'CON ERROR'] : COLOR['NO REPRODUCIDO']
    const juez = j ? `<h2>⚖️ Calificación del juez</h2>
        <p style="color:#${colorJuez};font-weight:600">${html(lineaJuez(j))}</p>
        ${j.criterios.length ? `<ul>${j.criterios.map(c => `<li>${c.cumple ? '✅' : '❌'} <strong>${html(c.criterio)}:</strong> ${html(c.explicacion)}</li>`).join('')}</ul>` : ''}
        ${j.resumen ? `<p>📝 ${html(j.resumen)}</p>` : ''}
        ${j.modelo && j.nota ? `<p class="meta">Juez: ${html(j.modelo)} (Groq)</p>` : ''}` : ''
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>${ESTILOS}</style></head><body>
<h1>${html(r.id)} · ${html(r.titulo)}</h1>
<p class="meta">${html(r.agente)} · ${html(r.categoria)} · ejecutado el ${fecha.toLocaleString('es-SV')}</p>
<p class="meta">${html(lineaTrazabilidad(r))}</p>
<p>${insignia(r.estado)}</p>${repeticiones}${errores}
<h2>Qué se espera del agente</h2><p>${html(r.esperado || '—')}</p>
${juez}
${r.capturaInicial ? `<h2>Chat abierto</h2>${img(r.capturaInicial)}` : ''}
${r.turnos.length ? `<h2>Conversación</h2>${turnos}` : ''}
</body></html>`
}

// Índice con todas las ejecuciones (las más recientes primero) y enlaces a su Word y PDF.
export function paginaIndice(historial: EntradaHistorial[]): string {
    const filas = [...historial].sort((a, b) => b.fecha.localeCompare(a.fecha))
    const conteo = (e: EstadoCaso) => filas.filter(f => f.estado === e).length
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Resultados de pruebas</title><style>${ESTILOS}</style></head><body>
<h1>Resultados de pruebas · Geminys QA</h1>
<p class="meta">${filas.length} ejecuciones · ✅ ${conteo('PASADO')} pasadas · ❌ ${conteo('CON ERROR')} con error · 🔍 ${conteo('NO EVALUADO')} no evaluadas · ⚠️ ${conteo('NO REPRODUCIDO')} no reproducidas</p>
<table><tr><th>Fecha</th><th>Caso</th><th>Agente · Grupo · Severidad</th><th>Estado</th><th>Detalle</th><th>Evidencia</th></tr>
${filas.map(f => `<tr><td>${new Date(f.fecha).toLocaleString('es-SV')}</td>
<td><strong>${html(f.id)}</strong><br>${html(f.titulo)}</td>
<td>${html(f.agente)}<br><span class="meta">${html([f.grupo ?? f.categoria, f.severidad].filter(Boolean).join(' · '))}${f.refSuite ? `<br>${html(f.refSuite)}` : ''}</span></td>
<td>${insignia(f.estado)}${f.nota ? `<br><span class="meta">⚖️ Juez: ${f.nota}/5</span>` : ''}${f.repeticiones ? `<br><span class="meta">🔁 ${html(f.repeticiones)}</span>` : ''}</td><td>${f.errores.map(e => html(e)).join('<br>') || '—'}</td>
<td><a href="${encodeURI(f.archivo)}.pdf">PDF</a> · <a href="${encodeURI(f.archivo)}.docx">Word</a></td></tr>`).join('\n')}
</table></body></html>`
}

export default ReporteCasos
