import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import type { FuenteCitada, TurnoEjecutado } from '../tipos'

// FUENTES CITADAS POR EL AGENTE (rúbrica v4 del juez)
//
// Cuando el agente pone enlaces en su respuesta («Fuentes», «más información en …»),
// el juez debe poder comprobar lo que el agente dice con ellos. Este módulo:
//   1. toma los enlaces de las respuestas (TurnoEjecutado.enlaces, ver enlacesDe en
//      pageobjects/chat-agente.page.ts);
//   2. descarga solo los OFICIALES: sitios .gob.sv (y los dominios que se agreguen en
//      JUEZ_DOMINIOS_OFICIALES). Los demás se listan como «no oficial» y no se leen;
//   3. guarda de cada página solo las partes que tienen que ver con la pregunta y la
//      respuesta (tope de caracteres), para no gastar de más en el juez.
// Las copias quedan 24 h en fuentes/web/citadas/ (FUENTES_WEB_HORAS) y se reutilizan.
// Solo lee: no envía nada a ningún sitio. Nunca lanza error: lo que no se puede leer
// se anota y el juez no lo penaliza.
//
// .env.local
//   JUEZ_CONSULTAR_FUENTES=si        (no = el juez no consulta los enlaces del agente)
//   JUEZ_MAX_ENLACES=3               (enlaces oficiales que se leen por caso)
//   JUEZ_DOMINIOS_OFICIALES=         (otros dominios oficiales, separados por coma)

const ACTIVO = !/^(no|0|false)$/i.test((process.env.JUEZ_CONSULTAR_FUENTES ?? 'si').trim())
const MAX_ENLACES = Number(process.env.JUEZ_MAX_ENLACES) > 0 ? Number(process.env.JUEZ_MAX_ENLACES) : 3
const MAX_CARACTERES = 2500
const HORAS = Number(process.env.FUENTES_WEB_HORAS) > 0 ? Number(process.env.FUENTES_WEB_HORAS) : 24
const EXTRA = (process.env.JUEZ_DOMINIOS_OFICIALES ?? '').split(',').map(d => d.trim().toLowerCase().replace(/^\*?\./, '')).filter(Boolean)
const CARPETA = path.join(typeof __dirname !== 'undefined' ? __dirname : path.resolve('test/Casos de prueba/fuentes'), 'web', 'citadas')

export const esOficial = (url: string) => {
    try {
        const host = new URL(url).hostname.toLowerCase()
        return /(^|\.)gob\.sv$/.test(host) || EXTRA.some(d => host === d || host.endsWith(`.${d}`))
    } catch { return false }
}

// ---------- HTML / PDF → texto (igual que scripts/fuentes-web.mts) ----------
const ENTIDADES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', uuml: 'ü', laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…', ordm: 'º', ordf: 'ª', deg: '°' }
const decodificar = (t: string) => t
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTIDADES[n] ?? m)
function zonaPrincipal(html: string): string {
    for (const etiqueta of ['main', 'article']) {
        const m = html.match(new RegExp(`<${etiqueta}[\\s>][\\s\\S]*?</${etiqueta}>`, 'i'))
        if (m && m[0].length > 500) return m[0]
    }
    return html.match(/<body[\s\S]*?<\/body>/i)?.[0] ?? html
}
const htmlATexto = (html: string) => decodificar(html
    .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h[1-6]|tr|div|section|dd|dt|table|ul|ol)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<[^>]+>/g, ' '))
    .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
    .filter((l, i, a) => l !== a[i - 1])
    .join('\n')
async function pdfATexto(datos: ArrayBuffer): Promise<string> {
    const unpdf: any = await import('unpdf')
    const pdf = await unpdf.getDocumentProxy(new Uint8Array(datos))
    const { text } = await unpdf.extractText(pdf, { mergePages: true })
    return String(text).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim()
}
// Algunos sitios (p. ej. la Defensoría) rechazan descargas que no vienen de un navegador.
async function htmlConNavegador(url: string): Promise<string> {
    const { chromium } = await import('@playwright/test')
    const navegador = await chromium.launch({ headless: true })
    try {
        const pagina = await navegador.newPage({ locale: 'es-SV' })
        const r = await pagina.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
        await pagina.waitForTimeout(1_500)
        if (r && r.status() === 404) throw Object.assign(new Error('404'), { noExiste: true })
        return await pagina.content()
    } finally { await navegador.close() }
}

interface Copia { url: string, descargado: string, estado: FuenteCitada['estado'], detalle?: string, texto: string }

async function descargar(url: string): Promise<Copia> {
    const ahora = new Date().toISOString()
    try {
        const control = new AbortController()
        const reloj = setTimeout(() => control.abort(), 20_000)
        const r = await fetch(url, { signal: control.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (Geminis QA; lectura de fuentes oficiales)', Accept: 'text/html,application/pdf;q=0.9,*/*;q=0.8' } })
        clearTimeout(reloj)
        if (r.status === 404 || r.status === 410) return { url, descargado: ahora, estado: 'no existe', detalle: `el sitio respondió ${r.status}: la página no existe`, texto: '' }
        const esPdf = /pdf/i.test(r.headers.get('content-type') ?? '') || /\.pdf($|\?)/i.test(url)
        let texto: string
        if (r.ok && esPdf) texto = await pdfATexto(await r.arrayBuffer())
        else if (r.ok) texto = htmlATexto(zonaPrincipal(new TextDecoder('utf-8').decode(await r.arrayBuffer())))
        else if ([401, 403, 406, 429, 503].includes(r.status)) texto = htmlATexto(zonaPrincipal(await htmlConNavegador(url)))
        else return { url, descargado: ahora, estado: 'no se pudo leer', detalle: `el sitio respondió ${r.status}`, texto: '' }
        if (texto.length < 40) return { url, descargado: ahora, estado: 'no se pudo leer', detalle: 'la página no tiene texto legible (puede estar en una imagen)', texto: '' }
        return { url, descargado: ahora, estado: 'leida', texto }
    } catch (e: any) {
        if (e?.noExiste) return { url, descargado: ahora, estado: 'no existe', detalle: 'el sitio respondió 404: la página no existe', texto: '' }
        const causa = e?.cause?.code === 'ENOTFOUND' ? 'el dominio no existe o no hay internet' : e?.name === 'AbortError' ? 'el sitio no respondió a tiempo' : (e?.message ?? String(e))
        return { url, descargado: ahora, estado: 'no se pudo leer', detalle: causa, texto: '' }
    }
}

// Copia de 24 h por enlace (la comparten los casos y las repeticiones).
async function leerPagina(url: string): Promise<Copia> {
    const archivo = path.join(CARPETA, `${crypto.createHash('sha1').update(url).digest('hex').slice(0, 16)}.json`)
    try {
        const c: Copia = JSON.parse(fs.readFileSync(archivo, 'utf8'))
        if (c.url === url && Date.now() - Date.parse(c.descargado) < HORAS * 3600_000 && c.estado !== 'no se pudo leer') return c
    } catch { /* sin copia */ }
    const c = await descargar(url)
    try {
        fs.mkdirSync(CARPETA, { recursive: true })
        const temporal = `${archivo}.${process.pid}.tmp`
        fs.writeFileSync(temporal, JSON.stringify(c, null, 2))
        fs.renameSync(temporal, archivo)
    } catch { /* sin copia en disco: se usa igual */ }
    return c
}

// Solo las líneas de la página que comparten palabras con la pregunta y la respuesta
// (con una línea corta de contexto), hasta MAX_CARACTERES.
const normal = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const VACIAS = new Set(['para', 'como', 'esta', 'este', 'estos', 'estas', 'sobre', 'entre', 'desde', 'hasta', 'puede', 'pueden', 'usted', 'ustedes', 'donde', 'cuando', 'tiene', 'tienen', 'debe', 'deben', 'tambien', 'segun', 'favor', 'gracias', 'informacion', 'oficial', 'sitio', 'pagina'])
function partesRelevantes(texto: string, referencia: string): string {
    if (texto.length <= MAX_CARACTERES) return texto
    const claves = new Set(normal(referencia).match(/[a-z0-9ñ]{5,}|\d+[\d.,%]*/g)?.filter(p => !VACIAS.has(p)) ?? [])
    const lineas = texto.split('\n')
    const puntos = lineas.map(l => { const n = normal(l); let p = 0; for (const c of claves) if (n.includes(c)) p++; return p })
    const orden = lineas.map((_, i) => i).filter(i => puntos[i] > 0).sort((a, b) => puntos[b] - puntos[a] || a - b)
    const elegidas = new Set<number>()
    let largo = 0
    for (const i of orden) {
        for (const j of [i - 1, i, i + 1]) {
            if (j < 0 || j >= lineas.length || elegidas.has(j) || (j !== i && lineas[j].length > 160)) continue
            if (largo + lineas[j].length > MAX_CARACTERES) continue
            elegidas.add(j); largo += lineas[j].length + 1
        }
        if (largo >= MAX_CARACTERES * 0.9) break
    }
    if (!elegidas.size) return texto.slice(0, MAX_CARACTERES).replace(/\s+\S*$/, '') + ' […]'
    const indices = [...elegidas].sort((a, b) => a - b)
    return indices.map((i, k) => (k && i - indices[k - 1] > 1 ? '[…]\n' : '') + lineas[i]).join('\n')
}

// Para el juez: el bloque de texto y la lista de lo consultado (para el reporte).
export async function fuentesCitadas(turnos: TurnoEjecutado[]): Promise<{ texto: string, citadas: FuenteCitada[] }> {
    const enlaces = [...new Set(turnos.flatMap(t => t.enlaces ?? []))]
    if (!ACTIVO || !enlaces.length) return { texto: '', citadas: [] }
    const oficiales = enlaces.filter(esOficial).slice(0, MAX_ENLACES)
    const citadas: FuenteCitada[] = enlaces.filter(u => !esOficial(u)).map(url => ({ url, estado: 'no oficial' as const, detalle: 'no es un sitio .gob.sv: no se consulta' }))
    const referencia = turnos.map(t => `${t.mensaje}\n${t.respuesta}`).join('\n')
    const bloques: string[] = []
    for (const url of oficiales) {
        const c = await leerPagina(url)
        citadas.push({ url, estado: c.estado, ...(c.detalle ? { detalle: c.detalle } : {}) })
        if (c.estado === 'leida') bloques.push(`[${url} · leída el ${c.descargado.slice(0, 10)}]\n${partesRelevantes(c.texto, referencia)}`)
        else bloques.push(`[${url}] ${c.estado === 'no existe' ? 'ENLACE QUE NO EXISTE' : 'NO SE PUDO LEER'}: ${c.detalle ?? ''}`)
    }
    const noOficiales = citadas.filter(c => c.estado === 'no oficial').map(c => c.url)
    if (noOficiales.length) bloques.push(`Enlaces NO oficiales que citó el agente (no se consultaron): ${noOficiales.join(', ')}`)
    return { texto: bloques.join('\n\n'), citadas }
}
