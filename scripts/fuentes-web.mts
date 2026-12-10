import crypto from 'crypto'
import fs from 'fs'
import path from 'path'

// Descarga las páginas oficiales que el juez usa como FUENTE (solo sitios .gob.sv).
//   npm run fuentes                     → descarga todas
//   npm run fuentes -- --id bcr-ntlcu   → solo esa
//   npm run fuentes -- --si-vencido     → solo si alguna copia falta o tiene más de
//                                         FUENTES_WEB_HORAS horas (24 por defecto).
//                                         Lo usa Playwright antes de cada ejecución.
//   npm run fuentes -- --comparar       → no descarga: solo compara las copias guardadas
//                                         con la ficha (ver «Comparación con la ficha»).
// Después de descargar, siempre compara cada página con la ficha del agente y deja el
// resultado en test/Casos de prueba/fuentes/web/diferencias.txt.
// La lista está en test/Casos de prueba/fuentes/paginas-oficiales.json y cada copia
// queda en test/Casos de prueba/fuentes/web/<id>.json con su fecha de descarga.
// Si una página no carga, se conserva la copia anterior y se anota el error.
// Solo lee: no envía nada a ningún sitio.

const RAIZ = path.resolve(import.meta.dirname, '..')
const CARPETA = path.join(RAIZ, 'test', 'Casos de prueba', 'fuentes')
const LISTA = path.join(CARPETA, 'paginas-oficiales.json')
const CARPETA_WEB = path.join(CARPETA, 'web')
const argumento = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined }
const HORAS = Number(process.env.FUENTES_WEB_HORAS) > 0 ? Number(process.env.FUENTES_WEB_HORAS) : 24

interface Pagina { id: string, nombre: string, url: string, agentes: string[], temas?: string[], clave?: string, filtro?: string, articulos?: string[], maxCaracteres?: number, vigilarImagenes?: boolean }

const leerJson = (ruta: string) => { try { return JSON.parse(fs.readFileSync(ruta, 'utf8')) } catch { return null } }
const paginas: Pagina[] = (leerJson(LISTA)?.paginas ?? []).filter((p: Pagina) => !argumento('id') || p.id === argumento('id'))
fs.mkdirSync(CARPETA_WEB, { recursive: true })

if (process.argv.includes('--si-vencido')) {
    const limite = Date.now() - HORAS * 3600_000
    const vencidas = paginas.filter(p => { const c = leerJson(path.join(CARPETA_WEB, `${p.id}.json`)); return !c?.descargado || Date.parse(c.descargado) < limite })
    if (!vencidas.length) { console.log(`📄 Páginas oficiales del juez al día (copias de menos de ${HORAS} h).`); process.exit(0) }
}

// ---------- HTML / PDF → texto ----------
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

function htmlATexto(html: string): string {
    return decodificar(html
        .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe)[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|li|h[1-6]|tr|div|section|dd|dt|table|ul|ol)>/gi, '\n')
        .replace(/<\/(td|th)>/gi, ' | ')
        .replace(/<[^>]+>/g, ' '))
        .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
        .filter((l, i, a) => l !== a[i - 1])
        .join('\n')
}

async function pdfATexto(datos: ArrayBuffer): Promise<string> {
    let unpdf: any
    try { unpdf = await import('unpdf') } catch { throw new Error('falta la librería unpdf (ejecute npm install)') }
    const pdf = await unpdf.getDocumentProxy(new Uint8Array(datos))
    const { text } = await unpdf.extractText(pdf, { mergePages: true })
    return String(text).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim()
}

// En un PDF de normas: solo los artículos pedidos («Art. 20.-» hasta el siguiente «Art. NN.-»).
function articulos(texto: string, numeros: string[]): string {
    const partes = numeros.map(n => {
        const inicio = texto.search(new RegExp(`Art\\.?\\s*${n}\\s*\\.?-`, 'i'))
        if (inicio < 0) return `(No se encontró el Art. ${n} en el documento.)`
        const resto = texto.slice(inicio + 6)
        const fin = resto.search(/\bArt\.?\s*\d+(-[A-Z])?\s*\.?-/)
        return texto.slice(inicio, fin < 0 ? undefined : inicio + 6 + fin).trim()
    })
    return partes.join('\n\n')
}

// Solo las líneas que cumplen el filtro, con una línea corta de contexto antes y después.
function filtrar(texto: string, filtro?: string): string {
    if (!filtro) return texto
    const re = new RegExp(filtro, 'i')
    const lineas = texto.split('\n')
    const guardar = new Set<number>()
    // El contexto solo se agrega si es una línea corta (un título, «Opción 1»…), no un párrafo ajeno.
    lineas.forEach((l, i) => { if (re.test(l)) [i - 1, i, i + 1].forEach(j => j >= 0 && j < lineas.length && (j === i || lineas[j].length <= 160) && guardar.add(j)) })
    return [...guardar].sort((a, b) => a - b).map(i => lineas[i]).join('\n')
}

const imagenesDe = (html: string, base: string) => [...new Set([...html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)]
    .map(m => { try { return new URL(decodificar(m[1]), base).href } catch { return '' } })
    .filter(u => /\.(jpe?g|png|webp|gif)(\?|$)/i.test(u) && !/logo|icon|sprite|banner|avatar/i.test(u)))]

// Abre la página con el Chromium del proyecto (Playwright) y devuelve el HTML ya cargado.
async function htmlConNavegador(url: string): Promise<string> {
    let chromium: any
    try { ({ chromium } = await import('@playwright/test')) } catch { throw new Error('el sitio rechazó la descarga (403) y no se encontró Playwright para abrirla con el navegador') }
    const navegador = await chromium.launch({ headless: true })
    try {
        const pagina = await navegador.newPage({ locale: 'es-SV' })
        const r = await pagina.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 })
        await pagina.waitForTimeout(2_000)   // por si el sitio muestra primero una verificación
        if (r && r.status() >= 400 && !(await pagina.content()).includes('</main>')) throw new Error(`el sitio respondió ${r.status()} también al abrirlo con el navegador`)
        return await pagina.content()
    } finally { await navegador.close() }
}

// ---------- Descarga ----------
let errores = 0
const soloComparar = process.argv.includes('--comparar')
for (const p of soloComparar ? [] : paginas) {
    const archivo = path.join(CARPETA_WEB, `${p.id}.json`)
    const anterior = leerJson(archivo)
    try {
        const url = new URL(p.url)
        if (!/(^|\.)gob\.sv$/i.test(url.hostname)) throw new Error(`${url.hostname} no es un sitio .gob.sv: no se descarga`)
        const control = new AbortController()
        const reloj = setTimeout(() => control.abort(), 45_000)
        const r = await fetch(url, { signal: control.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (Geminys QA; lectura de fuentes oficiales)', Accept: 'text/html,application/pdf;q=0.9,*/*;q=0.8' } })
        clearTimeout(reloj)
        const esPdf = /pdf/i.test(r.headers.get('content-type') ?? '') || /\.pdf$/i.test(url.pathname)
        let texto: string, imagenes: string[] = [], sha256: string, conNavegador = false
        if (r.ok && esPdf) {
            const datos = await r.arrayBuffer()
            // La huella se calcula ANTES de leer el PDF: la librería se queda con los datos
            // (por eso antes salía «Cannot perform Construct on a detached ArrayBuffer»).
            sha256 = crypto.createHash('sha256').update(Buffer.from(datos)).digest('hex')
            texto = await pdfATexto(datos.slice(0))
        } else {
            let html: string
            if (r.ok) html = new TextDecoder('utf-8').decode(await r.arrayBuffer())
            // Algunos sitios (p. ej. la Defensoría) rechazan descargas que no vienen de un
            // navegador (403). Se abre la página con el Chromium del proyecto, como una persona.
            else if (!esPdf && [401, 403, 406, 429, 503].includes(r.status)) { html = await htmlConNavegador(url.href); conNavegador = true }
            else throw new Error(`el sitio respondió ${r.status}`)
            sha256 = crypto.createHash('sha256').update(html).digest('hex')
            const zona = zonaPrincipal(html)
            texto = htmlATexto(zona)
            if (p.vigilarImagenes) imagenes = imagenesDe(zona, url.href)
        }
        if (p.articulos?.length) texto = articulos(texto, p.articulos)
        texto = filtrar(texto, p.filtro)
        const max = p.maxCaracteres ?? 3000
        if (texto.length > max) texto = texto.slice(0, max).replace(/\s+\S*$/, '') + ' […]'
        const ahora = new Date().toISOString()
        const registro: any = { id: p.id, nombre: p.nombre, url: p.url, descargado: ahora, sha256, texto, imagenes, ...(conNavegador ? { conNavegador: true } : {}) }
        // Imagen nueva (por ejemplo, el BCR publicó la tabla de tasas del semestre siguiente).
        const antes: string[] = anterior?.imagenes ?? []
        if (p.vigilarImagenes && antes.length && imagenes.join('|') !== antes.join('|')) {
            registro.cambioImagenes = { fecha: ahora, antes, ahora: imagenes }
            console.log(`⚠️  ${p.nombre}: cambió la imagen publicada. Puede ser una tabla nueva: revísela y actualice la ficha (T-04).\n    ${imagenes.join('\n    ')}`)
        } else if (anterior?.cambioImagenes) registro.cambioImagenes = anterior.cambioImagenes
        fs.writeFileSync(archivo, JSON.stringify(registro, null, 2))
        console.log(`✅ ${p.nombre}: ${texto.length} caracteres${imagenes.length ? ` · ${imagenes.length} imagen/es` : ''}${conNavegador ? ' (abierta con el navegador)' : ''}`)
    } catch (e: any) {
        errores++
        const causa = e?.cause?.code || e?.cause?.message
        const mensaje = e?.name === 'AbortError' ? 'el sitio no respondió a tiempo'
            : e?.message === 'fetch failed' ? `no se pudo conectar con el sitio${causa ? ` (${causa})` : ''}; revise internet o el proxy de la red`
            : (e?.message ?? String(e))
        if (anterior) fs.writeFileSync(archivo, JSON.stringify({ ...anterior, ultimoError: { fecha: new Date().toISOString(), mensaje } }, null, 2))
        console.log(`❌ ${p.nombre}: ${mensaje}${anterior?.descargado ? ` (se sigue usando la copia del ${anterior.descargado.slice(0, 10)})` : ' (sin copia anterior: el juez no la usará)'}`)
    }
}
if (!soloComparar) console.log(`\n📄 Páginas oficiales del juez: ${paginas.length - errores} de ${paginas.length} descargadas en ${path.relative(RAIZ, CARPETA_WEB)}`)



// ---------- Comparación con la ficha ----------
// No cambia la ficha ni la página: saca de cada página los datos con formato fijo
// (teléfonos, correos, porcentajes, montos en USD, horas y sitios .gob.sv) y los busca
// en la ficha del agente. Así se ve si la ficha y la fuente oficial dicen lo mismo.
//   · En la página y en la ficha ............ coinciden.
//   · En la página, NO en la ficha .......... REVISAR: dato nuevo o que cambió (o que la
//                                              ficha no trae). Si está en los datos de
//                                              referencia, se indica.
//   · En la ficha, no en esta página ........ informativo: cada página cubre solo una parte.
//     Se toman de los temas de la página o, si la página tiene «clave» (ej. "SSF"), de las
//     partes de la ficha que nombran a esa institución.
// Lo que no tiene formato fijo (frases, requisitos) no se compara: eso lo revisa el juez.

const LINEAS_CORTAS = ['910', '911', '131', '127']   // números cortos de servicio público

function datosDe(texto: string): Map<string, string> {
    const d = new Map<string, string>()   // clave normalizada → cómo se ve
    const poner = (tipo: string, valor: string, visto: string) => d.set(`${tipo}:${valor}`, `${visto.trim()}`)
    for (const m of texto.matchAll(/\b\d{4}-\d{4}\b/g)) poner('tel', m[0], m[0])
    for (const n of LINEAS_CORTAS) for (const m of texto.matchAll(new RegExp(`(?<![\\d$.,])\\b${n}\\b(?![\\d%.,]\\d)`, 'g'))) poner('tel', n, m[0])
    for (const m of texto.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) poner('correo', m[0].toLowerCase(), m[0])
    for (const m of texto.matchAll(/(\d{1,3}(?:[.,]\d{1,2})?)\s?%/g)) poner('pct', String(Number(m[1].replace(',', '.'))), m[0])
    for (const m of texto.matchAll(/(?:US\$|USD|\$)\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/g)) poner('usd', Number(m[1].replace(/,/g, '')).toFixed(2), m[0])
    for (const m of texto.matchAll(/\b(\d{1,2}):(\d{2})\s*(a\.?\s?m\.?|p\.?\s?m\.?)?/gi)) {
        let h = Number(m[1]); const pm = /^p/i.test(m[3] ?? '')
        if (pm && h < 12) h += 12
        if (/^a/i.test(m[3] ?? '') && h === 12) h = 0
        poner('hora', `${String(h).padStart(2, '0')}:${m[2]}`, m[0])
    }
    for (const m of texto.matchAll(/\b(?:www\.)?((?:[\w-]+\.)+gob\.sv)\b/gi)) poner('sitio', m[1].toLowerCase(), m[0])
    return d
}

// Partes de un texto separadas por punto y aparte, «;» o un punto seguido de mayúscula, fuera de paréntesis
// (un decimal como 33.72 no lleva espacio después del punto, así que no se corta).
function partes(texto: string): string[] {
    const salida: string[] = []; let actual = '', nivel = 0
    for (let i = 0; i < texto.length; i++) {
        const c = texto[i]
        if (c === '(') nivel++
        if (c === ')') nivel = Math.max(0, nivel - 1)
        if (nivel === 0 && (c === '\n' || c === ';' || (c === '.' && /^\s+[A-ZÁÉÍÓÚÑ¿]/.test(texto.slice(i + 1, i + 4))))) { salida.push(actual); actual = '' } else actual += c
    }
    return [...salida, actual].map(t => t.trim()).filter(Boolean)
}

interface Ficha { agente: string, version: string, comun: string, temas: Record<string, string> }
function leerFichas(): Ficha[] {
    return fs.readdirSync(CARPETA).filter(f => /^ficha-.+\.ts$/.test(f)).map(f => {
        const t = fs.readFileSync(path.join(CARPETA, f), 'utf8')
        const temas: Record<string, string> = {}
        for (const m of t.matchAll(/'(T-\d{2})':\s*`([\s\S]*?)`/g)) temas[m[1]] = m[2]
        return { agente: t.match(/agente:\s*'([^']+)'/)?.[1] ?? f, version: t.match(/version:\s*'([^']+)'/)?.[1] ?? f, comun: t.match(/comun:\s*`([\s\S]*?)`/)?.[1] ?? '', temas }
    })
}

function compararConFichas() {
    const fichas = leerFichas()
    const referencia = (() => { try { return [...fs.readFileSync(path.join(CARPETA, 'datos-referencia.ts'), 'utf8').matchAll(/dato:\s*'([^']*)'/g)].map(m => m[1]).join('\n') } catch { return '' } })()
    const datosReferencia = datosDe(referencia)
    const lineas: string[] = [`COMPARACIÓN ENTRE LAS PÁGINAS OFICIALES Y LAS FICHAS · ${new Date().toLocaleString('es-SV')}`,
        'Solo se comparan datos con formato fijo: teléfonos, correos, porcentajes, montos en USD, horas y sitios .gob.sv.',
        'Nada se cambia: es un aviso para revisar la ficha o la página.', '']
    let revisar = 0
    for (const p of paginas) {
        const copia = leerJson(path.join(CARPETA_WEB, `${p.id}.json`))
        if (!copia?.texto) { lineas.push(`== ${p.nombre}\n   Sin copia descargada: no se comparó.\n`); continue }
        const deLaPagina = datosDe(copia.texto)
        for (const agente of p.agentes) {
            const ficha = fichas.find(f => f.agente === agente)
            if (!ficha) { lineas.push(`== ${p.nombre} · ${agente}\n   No hay ficha de este agente en la carpeta fuentes: no se comparó.\n`); continue }
            const todaLaFicha = datosDe([ficha.comun, ...Object.values(ficha.temas)].join('\n'))
            // Lo que la página debería cubrir: sus temas, o las partes de la ficha que nombran su «clave».
            const textoDeLaPagina = p.temas?.length ? p.temas.map(t => ficha.temas[t] ?? '').join('\n') : [ficha.comun, ...Object.values(ficha.temas)].join('\n')
            const re = p.clave ? new RegExp(p.clave, 'i') : null
            const esperado = datosDe(re ? partes(textoDeLaPagina).filter(x => re.test(x)).join('\n') : textoDeLaPagina)
            const coinciden = [...deLaPagina].filter(([k]) => todaLaFicha.has(k)).map(([, v]) => v)
            const nuevos = [...deLaPagina].filter(([k]) => !todaLaFicha.has(k)).map(([k, v]) => datosReferencia.has(k) ? `${v} (está en los datos de referencia)` : v)
            const faltan = [...esperado].filter(([k]) => !deLaPagina.has(k)).map(([, v]) => v)
            revisar += nuevos.filter(v => !v.includes('datos de referencia')).length
            lineas.push(`== ${p.nombre} · ${p.url}`,
                `   Descargada: ${String(copia.descargado).slice(0, 10)} · comparada con: ${ficha.version}${p.temas?.length ? ` (${p.temas.join(', ')})` : ''}${p.clave ? ` · partes que nombran «${p.clave}»` : ''}`,
                `   Coinciden (en la página y en la ficha): ${coinciden.join(', ') || '—'}`,
                `   REVISAR · en la página, NO en la ficha: ${nuevos.join(', ') || '—'}`,
                `   Informativo · en la ficha, no en esta página: ${faltan.join(', ') || '—'}`)
            if (copia.imagenes?.length) lineas.push(`   Nota: parte de la página es imagen (${copia.imagenes.length}); sus datos no se pueden comparar.`)
            if (copia.cambioImagenes) lineas.push(`   ⚠ La imagen cambió el ${String(copia.cambioImagenes.fecha).slice(0, 10)}: revise si hay una tabla nueva para la ficha.`)
            lineas.push('')
        }
    }
    fs.writeFileSync(path.join(CARPETA_WEB, 'diferencias.txt'), lineas.join('\n'))
    console.log(`\n🔍 Comparación con la ficha: ${revisar ? `${revisar} dato/s de las páginas no están en la ficha (revisar)` : 'sin datos nuevos en las páginas'} · detalle en ${path.relative(RAIZ, path.join(CARPETA_WEB, 'diferencias.txt'))}`)
}

// Al final: las constantes de arriba ya existen.
compararConFichas()
