import { spawnSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import { generarConPlantilla, type Celda } from './plantilla-goes.mts'

// REVISIÓN DE QA: la persona corrige el resultado del juez (17 dic 2026).
//
// El juez es una IA y a veces se equivoca (califica por la letra, la ficha estaba mal, la prueba
// leyó mal la respuesta, o aprobó algo que está mal). Con «Corregir resultado» en el panel:
//   - En historial.json, la ejecución queda con el resultado de QA (estado) y guarda el del juez
//     (estadoJuez) y la revisión (revisionQA: resultado, causa, motivo, quién y cuándo). Así el
//     Excel, el dashboard y la evidencia de Jira usan el resultado de QA sin más cambios.
//   - El Word y el PDF del juez NO se tocan (son la evidencia original). Al lado, en la misma
//     carpeta, se crea «<ID> · Revisión de QA» (Word + PDF): el mismo reporte sin el análisis del juez
//     y con el apartado «Revisión de QA» (ver documentoRevision).
//   - Cada corrección queda en revisiones-qa.json (también las que se deshacen), para medir en
//     qué agentes y por qué se equivoca el juez y usar esos casos como ejemplos para ajustarlo.
//   - Desde el 18 dic 2026, si QA corrige a Pasa, el panel puede actualizar Jira (lib/jira-revision.mts):
//     el Sub Test pasa a PASADO con un comentario de QA con el motivo y el PDF de la revisión.
//   - El comentario de QA («Otro motivo») es obligatorio siempre; las demás causas son opcionales.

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
    // «Otro motivo» va siempre (su comentario es el motivo de QA que llega a Jira); las demás causas son opcionales.
    const claves = [...new Set(clavesCausa(o.causa).filter(c => c !== 'otro')), 'otro']
    if (claves.some(c => !CAUSAS[c])) throw new Error('Alguna de las causas marcadas no existe: recargue el panel.')
    o = { ...o, causa: claves.join(',') }
    const motivo = String(o.motivo ?? '').trim()
    if (motivo.length < 10) throw new Error('Escriba el comentario de QA con el motivo (al menos 10 caracteres): es obligatorio.')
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

// Lo que se hizo en Jira al corregir (estado, comentario, adjunto): queda en la ejecución.
export function anotarJiraRevision(carpeta: string, id: string, fecha: string, jira: any): any {
    const ruta = path.join(carpeta, 'historial.json')
    const historial: any[] = leerJson(ruta, [])
    const entrada = historial.find(h => h.id === id && h.fecha === fecha)
    if (!entrada?.revisionQA) return null
    entrada.revisionQA.jira = jira
    fs.writeFileSync(ruta, JSON.stringify(historial, null, 2))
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
// ---------- Documento de la corrección (18 dic 2026) ----------
// Ya no se crea la hoja «Revisión de QA» aparte: el documento es el MISMO reporte de evidencia de la
// ejecución (su Word con la plantilla GOES), editado así:
//   - al inicio, el apartado «Revisión de QA» (resultado final de QA, quién y cuándo; el motivo queda en el panel);
//   - sin comentarios del juez: fuera «Resumen», nota/alucinación/repeticiones de la ficha, «Motivo: Juez…»,
//     columnas de nota, criterios, métricas y explicación del juez; los estados CON ERROR pasan al resultado
//     de QA (PASADO), porque ya está el visto bueno de QA;
//   - se quitan: la conversación de las repeticiones 2 y siguientes, el «Análisis» del juez (qué se evaluó,
//     alucinación detectada, por qué no pasa), la «Matriz del juez», «Alucinaciones detectadas», el resumen
//     del juez y la escala de la nota;
//   - se quedan: portada, datos, resumen, ficha del caso, conversación de la Repetición 1, «Resultado de cada
//     repetición», «Reglas fijas», «Criterios de lo esperado» y las capturas de «Evidencia».
// El reporte original del juez no se toca: se escribe «<ID> · Revisión de QA.docx/.pdf» al lado.
const TITULO_ANALISIS = 'Análisis: qué se evaluó y con cuánto pasó'
const TABLAS_QUEDAN = /^(Resultado de cada repetición|Reglas fijas|Criterios de lo esperado|Verificaciones de pantalla)/
const TABLAS_SALEN = /^(Matriz del juez|Alucinaciones detectadas|Qué no se pudo evaluar|Dimensiones evaluadas|Cálculos revisados)/
const escXml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const textoXml = (xml: string) => desescapar([...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map(x => x[1]).join('')).trim()
// Cambia todo el texto de un párrafo o celda por «nuevo» (queda en el primer <w:t>, sin saltos de línea).
function ponerTexto(xml: string, nuevo: string): string {
    let primero = true
    return xml.replace(/<w:br\/>/g, '').replace(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g, () => {
        if (!primero) return ''
        primero = false
        return `<w:t xml:space="preserve">${escXml(nuevo)}</w:t>`
    })
}
const filasTabla = (tbl: string) => [...tbl.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map(m => m[0])
const celdasFila = (tr: string) => [...tr.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(m => m[0])
const rellenar = (tc: string, color: string) => tc.replace(/w:fill="[0-9A-Fa-f]{6}"/, `w:fill="${color}"`)
// Quita columnas de una tabla; el ancho que liberan se suma a la columna «ampliar».
function quitarColumnas(tbl: string, quitar: number[], ampliar: number): string {
    const anchos = [...tbl.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map(m => Number(m[1]))
    const libre = quitar.reduce((a, i) => a + (anchos[i] ?? 0), 0)
    const grid = anchos.map((w, i) => quitar.includes(i) ? '' : `<w:gridCol w:w="${i === ampliar ? w + libre : w}"/>`).join('')
    let salida = tbl.replace(/<w:tblGrid>[\s\S]*?<\/w:tblGrid>/, `<w:tblGrid>${grid}</w:tblGrid>`)
    for (const tr of filasTabla(tbl)) {
        const nueva = tr.replace(/<w:tc>[\s\S]*?<\/w:tc>/g, (() => { let i = -1; return (tc: string) => { i++; if (quitar.includes(i)) return ''; return i === ampliar ? tc.replace(/<w:tcW w:w="(\d+)"/, (_m, w) => `<w:tcW w:w="${Number(w) + libre}"`) : tc } })())
        salida = salida.replace(tr, nueva)
    }
    return salida
}
const desescapar = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

// Elementos de primer nivel del cuerpo (párrafos, tablas…), con su texto.
function elementosCuerpo(cuerpo: string): { xml: string, texto: string }[] {
    const lista: { xml: string, texto: string }[] = []
    let i = 0
    while (i < cuerpo.length) {
        const m = /<w:(p|tbl|sdt)[ >]|<w:[A-Za-z]+[^>]*\/>/g
        m.lastIndex = i
        const ini = m.exec(cuerpo)
        if (!ini) { if (cuerpo.slice(i).trim()) lista.push({ xml: cuerpo.slice(i), texto: '' }); break }
        if (ini.index > i && cuerpo.slice(i, ini.index).trim()) lista.push({ xml: cuerpo.slice(i, ini.index), texto: '' })
        if (!ini[1]) { lista.push({ xml: ini[0], texto: '' }); i = ini.index + ini[0].length; continue }
        // Fin del elemento contando los anidados del mismo nombre (tablas dentro de tablas).
        const nombre = ini[1], abre = new RegExp(`<w:${nombre}[ >]|</w:${nombre}>`, 'g')
        abre.lastIndex = ini.index + 1
        let nivel = 1, fin = cuerpo.length
        for (let t = abre.exec(cuerpo); t; t = abre.exec(cuerpo)) {
            nivel += t[0].startsWith('</') ? -1 : 1
            if (!nivel) { fin = t.index + t[0].length; break }
        }
        const xml = cuerpo.slice(ini.index, fin)
        lista.push({ xml, texto: desescapar([...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map(x => x[1]).join('')).trim() })
        i = fin
    }
    return lista
}

async function documentoRevision(carpeta: string, e: any, o: OpcionesRevision): Promise<{ archivos: string[], avisos: string[] }> {
    const r = e.revisionQA
    const destino = path.join(carpeta, ...`${r.archivo}`.split('/'))
    const docx = `${destino}.docx`, pdf = `${destino}.pdf`
    const avisos: string[] = [], archivos: string[] = []
    const original = e.archivo ? path.join(carpeta, ...`${e.archivo}.docx`.split('/')) : ''
    if (!original || !fs.existsSync(original)) {
        avisos.push(`No se encontró el Word original de la ejecución (${path.posix.basename(e.archivo ?? '')}.docx): no se pudo crear el documento de la corrección.`)
        return { archivos, avisos }
    }
    const JSZip: any = (await import('jszip')).default
    const zip = await JSZip.loadAsync(fs.readFileSync(original))
    let doc: string = await zip.file('word/document.xml').async('string')
    const inicio = doc.indexOf('>', doc.indexOf('<w:body')) + 1, finCuerpo = doc.lastIndexOf('<w:sectPr')
    const elementos = elementosCuerpo(doc.slice(inicio, finCuerpo))
    const quitar = new Set<number>()
    // 1. Repeticiones 2 y siguientes: desde «Repetición 2 · …» hasta antes del «Análisis».
    const analisis = elementos.map((x, i) => x.texto === TITULO_ANALISIS ? i : -1).filter(i => i >= 0)
    for (const a of analisis) {
        let desde = -1
        for (let i = a - 1; i >= 0 && !/^Conversaci(ones completas|ón completa)/.test(elementos[i].texto) && !/^Datos de la ejecución$/.test(elementos[i].texto); i--)
            if (/^Repetición \d+ · /.test(elementos[i].texto) && !/^Repetición 1 · /.test(elementos[i].texto)) desde = i
        if (desde >= 0) {
            for (let i = desde; i < a; i++) quitar.add(i)
            // El título dice cuántas repeticiones había: queda solo la primera.
            for (let i = desde - 1; i >= 0; i--) {
                if (/^Cada repetición es una conversación nueva/.test(elementos[i].texto)) quitar.add(i)
                if (/^Conversaciones completas \(/.test(elementos[i].texto)) {
                    elementos[i].xml = elementos[i].xml.replace(/Conversaciones completas \(\d+ repeticiones\)/, 'Conversación completa (Repetición 1)')
                    break
                }
            }
        }
        // 2. Análisis: título, líneas del juez, matriz, alucinaciones, resumen y escala. Quedan las tablas de TABLAS_QUEDAN.
        let fin = elementos.findIndex((x, i) => i > a && x.texto === 'Evidencia')
        if (fin < 0) fin = elementos.length
        let modo: 'quita' | 'queda' = 'quita'
        for (let i = a; i < fin; i++) {
            const t = elementos[i].texto
            if (TABLAS_QUEDAN.test(t)) modo = 'queda'
            else if (TABLAS_SALEN.test(t) || /^(Resumen del juez:|Escala de la nota:)/.test(t)) modo = 'quita'
            if (modo === 'quita') quitar.add(i)
        }
    }
    if (!analisis.length) avisos.push('El reporte original no tiene el apartado «Análisis» del juez: no se quitó nada de esa parte.')
    // 3. Sin comentarios del juez y con el resultado de QA en lugar del del juez (visto bueno de QA):
    //    estados CON ERROR → resultado de QA (Pasa / PASADO), en verde.
    const qaNombre = NOMBRE_RESULTADO[r.resultado] ?? r.resultado
    const qaColor = r.resultado === 'PASADO' ? 'C6EFCE' : r.resultado === 'CON ERROR' ? 'FFC7CE' : 'FFEB9C'
    const estadoJuezTexto = new RegExp(`\\b${String(r.estadoJuez).replace(/ /g, '\\s')}\\b`, 'g')
    for (const [i, x] of elementos.entries()) {
        if (quitar.has(i)) continue
        const t = x.texto, anterior = elementos[i - 1]?.texto ?? ''
        // «Resumen» (tabla con lo que evaluó el juez): sale completo.
        if (t === 'Resumen' || (x.xml.startsWith('<w:tbl') && anterior === 'Resumen')) { quitar.add(i); continue }
        // Comentarios del juez dentro de la conversación y notas sobre el juez.
        if (/^(Motivo: |Si una regla bloqueante falla)/.test(t)) { quitar.add(i); continue }
        if (/^Reglas fijas \(se revisan antes del juez\)/.test(t)) { x.xml = ponerTexto(x.xml, 'Reglas fijas'); x.texto = 'Reglas fijas'; continue }
        // «Repetición 1 · CON ERROR · nota del juez 1/5» → «Repetición 1 · PASADO» (en verde).
        if (/^Repetición \d+ · /.test(t)) { x.xml = ponerTexto(x.xml, t.replace(/ · .*$/, ` · ${r.resultado}`)).replace(/<w:color w:val="[0-9A-Fa-f]{6}"\/>/g, r.resultado === 'PASADO' ? '<w:color w:val="1B7F3B"/>' : '$&'); continue }
        // Capturas: «Repetición 2 (CON ERROR) · …» → «Repetición 2 (PASADO) · …».
        if (/^Repetición \d+ \(/.test(t)) { x.xml = ponerTexto(x.xml, t.replace(/\(([^)]*)\)/, `(${r.resultado})`)); continue }
        if (!x.xml.startsWith('<w:tbl')) continue
        let tbl = x.xml
        const etiqueta = (tr: string) => textoXml(celdasFila(tr)[0] ?? '')
        if (anterior === 'Datos de la ejecución') {
            for (const tr of filasTabla(tbl)) {
                const c = celdasFila(tr)
                if (etiqueta(tr) === 'Método') tbl = tbl.replace(tr, tr.replace(c[1], ponerTexto(c[1], 'Conversación nueva por caso; mensaje enviado tal cual. Resultado revisado y validado por QA contra el resultado esperado del Sub Test.')))
                if (etiqueta(tr) === 'Resultado') tbl = tbl.replace(tr, tr.replace(c[1], ponerTexto(c[1], `1 caso: ${qaNombre} (validado por QA)`)))
            }
        } else if (filasTabla(tbl).some(tr => etiqueta(tr) === 'Caso automatizado')) {
            // Ficha del caso: «Resultado» → resultado de QA; fuera alucinación, nota del juez y repeticiones.
            for (const tr of filasTabla(tbl)) {
                const c = celdasFila(tr), et = etiqueta(tr)
                if (/^(Alucinación|Nota del juez|Repeticiones)/.test(et)) tbl = tbl.replace(tr, '')
                else if (/^Resultado \(/.test(et)) tbl = tbl.replace(tr, tr.replace(c[1], rellenar(ponerTexto(c[1], `${qaNombre} (validado por QA)`), qaColor)))
            }
        } else if (anterior === 'Resultado de cada repetición') {
            // Solo «Rep.» y «Estado»: nota, criterios y métricas son del juez.
            for (const tr of filasTabla(tbl)) {
                const c = celdasFila(tr)
                if (c[1] && estadoJuezTexto.test(textoXml(c[1]))) tbl = tbl.replace(tr, tr.replace(c[1], rellenar(ponerTexto(c[1], r.resultado), qaColor)))
                estadoJuezTexto.lastIndex = 0
            }
            tbl = quitarColumnas(tbl, [2, 3, 4], 1)
        } else if (/^Criterios de lo esperado/.test(anterior)) {
            // Criterios con el visto bueno de QA, sin la explicación del juez.
            elementos[i - 1].xml = ponerTexto(elementos[i - 1].xml, 'Criterios de lo esperado (validados por QA)')
            for (const [n, tr] of filasTabla(tbl).entries()) {
                const c = celdasFila(tr)
                if (n > 0 && c[1] && r.resultado === 'PASADO') tbl = tbl.replace(tr, tr.replace(c[1], rellenar(ponerTexto(c[1], 'Cumple'), 'C6EFCE')))
            }
            tbl = quitarColumnas(tbl, [2], 0)
        }
        x.xml = tbl
    }

    // 4. Apartado «Revisión de QA» al inicio (antes de «Datos de la ejecución»), con los estilos de la plantilla.
    const filas: [string, Celda][] = [
        ['Resultado final (QA)', { texto: qaNombre, negrita: true, relleno: qaColor }],
        // El motivo de QA no va en el documento: queda en la pestaña «Revisión de QA» del panel (y en Jira).
        ['Revisado por', r.por],
        ['Fecha de la revisión', `${fechaHora(r.fecha)} (hora local)`]
    ]
    const plantilla = path.resolve(o.plantilla || 'plantillas/Plantilla_Reporte_GOES.docx')
    let bloqueQA = ''
    if (fs.existsSync(plantilla)) {
        const temporal = await JSZip.loadAsync(await generarConPlantilla(plantilla, { proyecto: '', fecha: '', elaboradoPor: '', tituloEncabezado: '', pie: '', bloques: [
            { tipo: 'titulo1', texto: 'Revisión de QA' },
            { tipo: 'parrafo', texto: `QA revisó la ejecución y dio su visto bueno: el resultado del caso es «${qaNombre}». Este documento es el reporte de la ejecución con el resultado validado por QA; el reporte original se conserva sin cambios.` },
            { tipo: 'tabla', anchos: [1.9, 4.6], primeraColumnaEtiqueta: true, filas: filas.map(([a, b]) => [a, b]) }
        ] }))
        const t: string = await temporal.file('word/document.xml').async('string')
        const T1 = t.match(/<w:pStyle w:val="([^"]+)"\/>(?:(?!<\/w:p>)[\s\S])*?Revisión de QA/)?.[1]
        const desde = T1 ? t.search(new RegExp(`<w:p[ >](?:(?!</w:p>)[\\s\\S])*?<w:pStyle w:val="${T1}"/>`)) : -1
        if (desde >= 0) bloqueQA = t.slice(desde, t.lastIndexOf('<w:sectPr'))
    }
    if (!bloqueQA) avisos.push('No se pudo armar el apartado «Revisión de QA» con la plantilla GOES.')
    const datos = elementos.findIndex(x => x.texto === 'Datos de la ejecución')
    const cuerpo = elementos.map((x, i) => (i === Math.max(datos, 0) ? bloqueQA : '') + (quitar.has(i) ? '' : x.xml)).join('')
    doc = doc.slice(0, inicio) + cuerpo + doc.slice(finCuerpo)
    zip.file('word/document.xml', doc)
    fs.writeFileSync(docx, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
    archivos.push(docx)
    // PDF igual al Word: con Microsoft Word (como el reporte original).
    fs.rmSync(pdf, { force: true })
    if (process.platform === 'win32') exportarConWord(docx, pdf)
    if (fs.existsSync(pdf)) archivos.push(pdf)
    else avisos.push('No se pudo exportar el PDF con Word (¿está instalado o tenía un diálogo abierto?). El Word sí se creó.')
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
