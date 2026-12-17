import { spawnSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { generarConPlantilla, type Bloque, type Celda } from './plantilla-goes.mts'

// REVISIÓN DE QA: la persona corrige el resultado del juez (17 dic 2026).
//
// El juez es una IA y a veces se equivoca (califica por la letra, la ficha estaba mal, la prueba
// leyó mal la respuesta, o aprobó algo que está mal). Con «Corregir resultado» en el panel:
//   - En historial.json, la ejecución queda con el resultado de QA (estado) y guarda el del juez
//     (estadoJuez) y la revisión (revisionQA: resultado, causa, motivo, quién y cuándo). Así el
//     Excel, el dashboard y la evidencia de Jira usan el resultado de QA sin más cambios.
//   - El Word y el PDF del juez NO se tocan (son la evidencia original). Al lado, en la misma
//     carpeta, se crea «<ID> · Revisión de QA» (Word con la plantilla GOES y PDF).
//   - Cada corrección queda en revisiones-qa.json (también las que se deshacen), para medir en
//     qué agentes y por qué se equivoca el juez y usar esos casos como ejemplos para ajustarlo.

export const RESULTADOS_QA = ['PASADO', 'CON ERROR', 'NO EVALUADO'] as const
export type ResultadoQA = typeof RESULTADOS_QA[number]
export const NOMBRE_RESULTADO: Record<string, string> = { 'PASADO': 'Pasa', 'CON ERROR': 'Falla', 'NO EVALUADO': 'Revisar', 'NO REPRODUCIDO': 'No ejecutado' }
export const CAUSAS: Record<string, string> = {
    letra: 'El juez calificó por la letra y no por el sentido',
    ficha: 'La ficha o el tema que recibió el juez estaba mal',
    fuente: 'QA verificó el dato en una fuente oficial',
    lectura: 'La prueba leyó mal la respuesta (sin respuesta, cortada…)',
    // (no hay «el juez aprobó algo que está mal»: los casos en PASADO no se corrigen desde el panel)
    otro: 'Otro motivo'
}

// Causas: se pueden marcar varias; se guardan como claves separadas por coma («letra,ficha»).
export const clavesCausa = (causa: string) => String(causa ?? '').split(',').map(c => c.trim()).filter(Boolean)
export const textoCausas = (causa: string) => clavesCausa(causa).map(c => CAUSAS[c] ?? c).join('; ')
// Lo que va en Excel, Jira y dashboard: las causas marcadas y, si escribió algo, su comentario.
export const explicacionQA = (r: { causa?: string, causaTexto?: string, motivo?: string }) =>
    [r.causaTexto ?? textoCausas(r.causa ?? ''), r.motivo].filter(Boolean).join('. ')

const leerJson = (ruta: string, porDefecto: any) => { try { return JSON.parse(fs.readFileSync(ruta, 'utf8')) } catch { return porDefecto } }
const dos = (n: number) => String(n).padStart(2, '0')
const fechaHora = (iso: string) => { const f = new Date(iso); return `${dos(f.getDate())}/${dos(f.getMonth() + 1)}/${f.getFullYear()} ${dos(f.getHours())}:${dos(f.getMinutes())}` }
const esc = (t: string) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export interface OpcionesRevision {
    carpeta: string                 // RESULTADOS_DIR
    id: string, fecha: string       // la ejecución (historial.json)
    resultado: ResultadoQA
    causa: string, motivo: string
    por: string                     // quién corrige
    plantilla?: string, elaboradoPor?: string, pie?: string
}

// Guarda la revisión y crea su Word/PDF. Devuelve la entrada actualizada y los archivos creados.
export async function registrarRevision(o: OpcionesRevision): Promise<{ entrada: any, archivos: string[], avisos: string[] }> {
    if (!RESULTADOS_QA.includes(o.resultado)) throw new Error('Elija el resultado: Pasa, Falla o Revisar.')
    const claves = [...new Set(clavesCausa(o.causa))]
    if (!claves.length || claves.some(c => !CAUSAS[c])) throw new Error('Marque al menos una opción de por qué se equivocó el juez.')
    o = { ...o, causa: claves.join(',') }
    const motivo = String(o.motivo ?? '').trim()
    if (claves.includes('otro') && motivo.length < 10) throw new Error('Marcó «Otro motivo»: explíquelo en el comentario (al menos 10 caracteres).')
    const causaTexto = textoCausas(o.causa)
    const ruta = path.join(o.carpeta, 'historial.json')
    const historial: any[] = leerJson(ruta, [])
    const entrada = historial.find(h => h.id === o.id && h.fecha === o.fecha)
    if (!entrada) throw new Error(`No encuentro la ejecución ${o.id} del ${fechaHora(o.fecha)} en el historial.`)
    const estadoJuez = entrada.revisionQA?.estadoJuez ?? entrada.estado
    if (o.resultado === estadoJuez && !entrada.revisionQA) throw new Error(`El juez ya dio «${NOMBRE_RESULTADO[estadoJuez] ?? estadoJuez}»: no hay nada que corregir.`)
    const ahora = new Date().toISOString()
    const base = entrada.archivo ? `${path.posix.dirname(entrada.archivo)}/${entrada.id} · Revisión de QA` : ''
    entrada.revisionQA = { estadoJuez, resultado: o.resultado, causa: o.causa, causaTexto, motivo, por: o.por, fecha: ahora, ...(base ? { archivo: base } : {}) }
    entrada.estadoJuez = estadoJuez
    entrada.estado = o.resultado
    // Si QA lo devuelve al resultado del juez, no queda como corrección.
    if (o.resultado === estadoJuez) { delete entrada.revisionQA; delete entrada.estadoJuez }
    fs.writeFileSync(ruta, JSON.stringify(historial, null, 2))
    registrarEnBitacora(o.carpeta, { accion: entrada.revisionQA ? 'corregir' : 'deshacer', id: entrada.id, agente: entrada.agente, ejecucion: entrada.fecha, estadoJuez, resultado: o.resultado, causa: o.causa, motivo, por: o.por, fecha: ahora })

    const archivos: string[] = [], avisos: string[] = []
    if (entrada.revisionQA && base) {
        const r = await documentoRevision(o.carpeta, entrada, o)
        archivos.push(...r.archivos); avisos.push(...r.avisos)
    }
    return { entrada, archivos, avisos }
}

// Deshace la corrección: la ejecución vuelve al resultado del juez. Los archivos de la revisión se
// quitan (quedan en la bitácora con quién y cuándo se deshizo).
export function deshacerRevision(carpeta: string, id: string, fecha: string, por: string): any {
    const ruta = path.join(carpeta, 'historial.json')
    const historial: any[] = leerJson(ruta, [])
    const entrada = historial.find(h => h.id === id && h.fecha === fecha)
    if (!entrada?.revisionQA) throw new Error('Esta ejecución no tiene una corrección de QA.')
    const { estadoJuez, archivo } = entrada.revisionQA
    entrada.estado = estadoJuez
    delete entrada.revisionQA; delete entrada.estadoJuez
    fs.writeFileSync(ruta, JSON.stringify(historial, null, 2))
    if (archivo) for (const ext of ['docx', 'pdf']) fs.rmSync(path.join(carpeta, ...`${archivo}.${ext}`.split('/')), { force: true })
    registrarEnBitacora(carpeta, { accion: 'deshacer', id, agente: entrada.agente, ejecucion: fecha, estadoJuez, resultado: estadoJuez, por, fecha: new Date().toISOString() })
    return entrada
}

function registrarEnBitacora(carpeta: string, registro: any) {
    const ruta = path.join(carpeta, 'revisiones-qa.json')
    const lista: any[] = leerJson(ruta, [])
    lista.push(registro)
    fs.writeFileSync(ruta, JSON.stringify(lista, null, 2))
}

// Por agente: ejecuciones calificadas por el juez y cuántas corrigió QA, y por qué.
export function resumenRevisiones(carpeta: string): { agente: string, calificadas: number, corregidas: number, causas: Record<string, number> }[] {
    const historial: any[] = leerJson(path.join(carpeta, 'historial.json'), [])
    const por = new Map<string, { agente: string, calificadas: number, corregidas: number, causas: Record<string, number> }>()
    for (const h of historial) {
        const estado = h.revisionQA?.estadoJuez ?? h.estado
        if (!['PASADO', 'CON ERROR', 'NO EVALUADO'].includes(estado) || (typeof h.nota !== 'number' && !h.revisionQA)) continue
        const a = por.get(h.agente) ?? { agente: h.agente, calificadas: 0, corregidas: 0, causas: {} }
        a.calificadas++
        if (h.revisionQA) { a.corregidas++; for (const c of clavesCausa(h.revisionQA.causa)) a.causas[c] = (a.causas[c] ?? 0) + 1 }
        por.set(h.agente, a)
    }
    return [...por.values()].sort((x, y) => x.agente.localeCompare(y.agente, 'es'))
}

// ---------- Word (plantilla GOES) y PDF de la revisión ----------
async function documentoRevision(carpeta: string, e: any, o: OpcionesRevision): Promise<{ archivos: string[], avisos: string[] }> {
    const r = e.revisionQA
    const destino = path.join(carpeta, ...`${r.archivo}`.split('/'))
    const docx = `${destino}.docx`, pdf = `${destino}.pdf`
    const avisos: string[] = [], archivos: string[] = []
    const jira = String(e.refSuite ?? '').match(/GOOG-\d+/)?.[0] ?? '—'
    const filas: [string, Celda][] = [
        ['Caso', `${e.id} · ${e.titulo ?? ''}`],
        ['Sub Test', jira],
        ['Agente', e.agente ?? '—'],
        ['Ejecución revisada', `${fechaHora(e.fecha)} (hora local)`],
        ['Resultado del juez', { texto: `${NOMBRE_RESULTADO[r.estadoJuez] ?? r.estadoJuez}${typeof e.nota === 'number' ? ` · nota ${e.nota}/5` : ''}`, relleno: r.estadoJuez === 'PASADO' ? 'C6EFCE' : 'FFC7CE' }],
        ['Resultado final (QA)', { texto: NOMBRE_RESULTADO[r.resultado] ?? r.resultado, negrita: true, relleno: r.resultado === 'PASADO' ? 'C6EFCE' : r.resultado === 'CON ERROR' ? 'FFC7CE' : 'FFEB9C' }],
        ['Por qué se equivocó el juez', clavesCausa(r.causa).map(c => `• ${CAUSAS[c] ?? c}`).join('\n')],
        ['Comentario de QA', r.motivo || '—'],
        ['Revisado por', r.por],
        ['Fecha de la revisión', `${fechaHora(r.fecha)} (hora local)`],
        ['Reporte original del juez', `${path.posix.basename(e.archivo ?? '')}.pdf / .docx (en esta misma carpeta; no se modificó)`]
    ]
    const bloques: Bloque[] = [
        { tipo: 'titulo1', texto: `Revisión de QA · ${e.id}` },
        { tipo: 'parrafo', texto: 'QA revisó el resultado que dio el juez de IA y lo corrigió. El resultado que vale es el de QA; el reporte original del juez se conserva sin cambios como evidencia.' },
        { tipo: 'tabla', anchos: [2.0, 4.5], primeraColumnaEtiqueta: true, filas: filas.map(([a, b]) => [a, b]) },
        ...(e.juez ? [{ tipo: 'titulo2' as const, texto: 'Lo que dijo el juez' }, { tipo: 'parrafo' as const, texto: e.juez, cursiva: true, color: '404040' }] : []),
        ...((e.errores ?? []).length ? [{ tipo: 'vinetas' as const, textos: (e.errores as string[]).slice(0, 5) }] : [])
    ]
    const plantilla = path.resolve(o.plantilla || 'plantillas/Plantilla_Reporte_GOES.docx')
    if (fs.existsSync(plantilla)) {
        try {
            const nombreAgente = String(e.agente ?? '').toUpperCase()
            fs.writeFileSync(docx, await generarConPlantilla(plantilla, {
                proyecto: `AGENTE ${nombreAgente}`, fecha: fechaHora(r.fecha).slice(0, 10), elaboradoPor: o.elaboradoPor || r.por,
                tituloEncabezado: `QA - Revisión de resultados · Agente ${e.agente}`, pie: o.pie || 'Trámites Internos - QA · Gemini Enterprise', bloques
            }))
            archivos.push(docx)
        } catch (err: any) { avisos.push(`No se pudo armar el Word con la plantilla: ${err?.message ?? err}`) }
    } else avisos.push(`No encontré la plantilla GOES (${plantilla}): solo se crea el PDF.`)
    // PDF: con Word (igual al Word) y, si no se puede, con Chrome.
    if (archivos.includes(docx) && process.platform === 'win32') exportarConWord(docx, pdf)
    if (!fs.existsSync(pdf)) {
        try { await pdfConChrome(pdf, filas, e) } catch (err: any) { avisos.push(`No se pudo crear el PDF: ${err?.message ?? err}`) }
    }
    if (fs.existsSync(pdf)) archivos.push(pdf)
    return { archivos, avisos }
}

function exportarConWord(docx: string, pdf: string) {
    const ps = [
        "$ErrorActionPreference = 'Stop'",
        '$word = New-Object -ComObject Word.Application', '$word.Visible = $false', '$word.DisplayAlerts = 0',
        `try { $d = $word.Documents.Open('${docx.replace(/'/g, "''")}', $false, $true); $d.Fields.Update() | Out-Null; $d.ExportAsFixedFormat('${pdf.replace(/'/g, "''")}', 17); $d.Close(0) } finally { $word.Quit() }`
    ].join('\n')
    spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', timeout: 120_000 })
}

async function pdfConChrome(pdf: string, filas: [string, Celda][], e: any) {
    const { chromium } = await import('@playwright/test')
    const texto = (c: Celda) => typeof c === 'string' ? c : c.texto
    const html = `<!doctype html><html lang="es"><meta charset="utf-8"><style>
body{font-family:Arial,sans-serif;font-size:11pt;color:#262626;margin:0}h1{color:#1B365D;font-size:18pt;border-bottom:2px solid #1B365D;padding-bottom:6px}
table{border-collapse:collapse;width:100%;margin-top:12px}td{border:1px solid #BFBFBF;padding:6px 8px;vertical-align:top}td:first-child{background:#E8EEF7;font-weight:bold;width:30%}
.pie{margin-top:24px;color:#7F7F7F;font-size:9pt}</style>
<p style="color:#1B365D;font-weight:bold">Gobierno de El Salvador · Trámites Internos - QA</p>
<h1>Revisión de QA · ${esc(e.id)}</h1>
<p>QA revisó el resultado que dio el juez de IA y lo corrigió. El resultado que vale es el de QA; el reporte original del juez se conserva sin cambios como evidencia.</p>
<table>${filas.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(texto(b)).replace(/\n/g, '<br>')}</td></tr>`).join('')}</table>
${e.juez ? `<h2 style="color:#1B365D;font-size:13pt">Lo que dijo el juez</h2><p><i>${esc(e.juez)}</i></p>` : ''}
<p class="pie">Generado por el panel de Geminis QA.</p></html>`
    const temporal = path.join(os.tmpdir(), `revision-qa-${Date.now()}.html`)
    fs.writeFileSync(temporal, html)
    const navegador = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch())
    try {
        const pagina = await navegador.newPage()
        await pagina.goto(`file://${temporal.replace(/\\/g, '/')}`)
        await pagina.pdf({ path: pdf, format: 'Letter', printBackground: true, margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' } })
    } finally { await navegador.close(); fs.rmSync(temporal, { force: true }) }
}
