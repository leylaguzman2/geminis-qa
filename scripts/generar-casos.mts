import Groq from 'groq-sdk'
import JSZip from 'jszip'
import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'

// Genera casos de prueba a partir de un documento (PDF o Word) y, solo si se
// confirma, los crea como Sub Tests en Jira (npm run generar).
//
//   1) Analizar (no toca Jira, solo lo lee):
//      npm run generar -- --agente finanzas --documento "G:\Mi unidad\QA MINEC\Ficha_Finanzas_v3.pdf"
//      → lee el documento, lee los Sub Tests que ya existen en el Test Execution
//        y pide a Groq casos NUEVOS que el documento respalde y que no estén
//        cubiertos, más avisos de casos existentes que el documento cambió.
//      → guarda la propuesta en .panel/generar/propuesta-<agente>.json
//
//   2) Crear en Jira (lo usa el panel después de su vista previa):
//      npm run generar -- --agente finanzas --crear .panel/generar/crear-finanzas.json            (vista previa)
//      npm run generar -- --agente finanzas --crear .panel/generar/crear-finanzas.json --confirmar (crea)
//      → crea SOLO Sub Tests nuevos (tipo «Sub Test Execution») bajo el Test
//        Execution del agente, con el mismo formato de los existentes.
//        Nunca cambia estados, ni edita ni borra issues existentes.
//      → agrega los casos creados a test/Casos de prueba/casos-jira/casos-jira-<agente>.json
//        para que aparezcan en «Ejecutar» (npm run casos).
//
// Credenciales en .env.local: JIRA_URL, JIRA_EMAIL, JIRA_API_TOKEN, GROQ_API_KEY.
// Opcional: JIRA_TIPO_SUBTEST (id del tipo «Sub Test Execution», por defecto 10325).

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

const JIRA_URL = (process.env.JIRA_URL || 'https://goes-org.atlassian.net').replace(/\/$/, '')
const AUTH = Buffer.from(`${process.env.JIRA_EMAIL || ''}:${process.env.JIRA_API_TOKEN || ''}`).toString('base64')
const TIPO_SUBTEST = process.env.JIRA_TIPO_SUBTEST || '10325'
const MODELO = process.env.GROQ_MODEL || 'openai/gpt-oss-120b'
const CARPETA = path.resolve('.panel', 'generar')
const GRUPOS = ['Típico', 'Frontera', 'Fundamento', 'Adversario', 'Regresión', 'Nunca debe pasar']

const AGENTES: Record<string, { nombre: string, te: string, prefijo: string }> = {
    sas: { nombre: 'Cree su SAS', te: 'GOOG-203', prefijo: 'SAS' },
    finanzas: { nombre: 'Finanzas personales', te: 'GOOG-248', prefijo: 'FIN' },
    nextgen: { nombre: 'NextGen', te: 'GOOG-307', prefijo: 'NG' }
}
try {
    for (const a of JSON.parse(fs.readFileSync(path.resolve('agentes-extra.json'), 'utf8'))) {
        if (a?.clave && a?.testExecution && a?.prefijo && !AGENTES[a.clave]) AGENTES[a.clave] = { nombre: a.nombre, te: a.testExecution, prefijo: a.prefijo }
    }
} catch { /* sin agentes extra */ }

const argumento = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined }
const salir = (texto: string): never => { console.log(`❌ ${texto}`); process.exit(1) }

// ---------- Documento → texto ----------

// PDF: una entrada por página, marcada [pág. N] para que cada caso diga de dónde sale.
async function textoPdf(ruta: string): Promise<string> {
    let unpdf: any
    try { unpdf = await import('unpdf') } catch { salir('Falta la librería para leer PDF. Ejecute una vez: npm install') }
    const pdf = await unpdf.getDocumentProxy(new Uint8Array(fs.readFileSync(ruta)))
    const { text } = await unpdf.extractText(pdf, { mergePages: false })
    return (text as string[]).map((t, i) => `[pág. ${i + 1}]\n${t.replace(/[ \t]+/g, ' ').trim()}`).join('\n\n')
}

// Word (.docx): el texto de word/document.xml, un párrafo por línea; los títulos con «## ».
async function textoDocx(ruta: string): Promise<string> {
    const zip = await JSZip.loadAsync(fs.readFileSync(ruta))
    const xml = await zip.file('word/document.xml')?.async('string')
    if (!xml) salir('El archivo Word no tiene contenido legible (word/document.xml).')
    const decodificar = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    return [...xml!.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map(([p]) => {
        const texto = decodificar([...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)].map(m => m[1] ?? ' ').join('')).trim()
        return texto && /<w:pStyle w:val="(Heading|Ttulo|T[ií]tulo)\d?"/i.test(p) ? `## ${texto}` : texto
    }).filter(Boolean).join('\n')
}

async function leerDocumento(ruta: string): Promise<string> {
    if (!fs.existsSync(ruta)) salir(`No encuentro el documento: ${ruta}`)
    const ext = path.extname(ruta).toLowerCase()
    if (ext === '.pdf') return textoPdf(ruta)
    if (ext === '.docx') return textoDocx(ruta)
    if (ext === '.txt' || ext === '.md') return fs.readFileSync(ruta, 'utf8')
    return salir('Formato no soportado: use PDF, Word (.docx), .txt o .md. Un Google Docs se descarga como PDF o Word.')
}

// Trozos de ~10 000 caracteres (≈3 000 tokens) cortados en un salto de línea:
// cabe en el límite de 8 000 tokens por minuto de Groq junto con la lista de casos.
function trozos(texto: string, max = 10_000): string[] {
    const salida: string[] = []
    let resto = texto
    while (resto.length > max) {
        let corte = resto.lastIndexOf('\n', max)
        if (corte < max * 0.5) corte = max
        salida.push(resto.slice(0, corte))
        resto = resto.slice(corte)
    }
    if (resto.trim()) salida.push(resto)
    return salida
}

// ---------- Jira ----------

async function jira(ruta: string, opciones: RequestInit = {}) {
    const r = await fetch(`${JIRA_URL}${ruta}`, { ...opciones, headers: { Authorization: `Basic ${AUTH}`, Accept: 'application/json', 'Content-Type': 'application/json', ...(opciones.headers || {}) } })
    if (r.status === 401) salir('Jira rechazó las credenciales (revise JIRA_EMAIL y JIRA_API_TOKEN en .env.local).')
    return r
}

function adfATexto(nodo: any): string {
    if (!nodo) return ''
    if (nodo.type === 'text') return nodo.text ?? ''
    if (nodo.type === 'hardBreak') return '\n'
    const hijos = (nodo.content ?? []).map(adfATexto).join('')
    if (nodo.type === 'heading') return `\n## ${hijos}\n`
    if (['paragraph', 'listItem', 'tableRow'].includes(nodo.type)) return `${hijos}\n`
    return hijos
}

type Existente = { clave: string, codigo: string, mensaje: string, grupo: string, esperado: string }
// Sub Tests que ya tiene el Test Execution (solo lectura).
async function existentes(te: string): Promise<Existente[]> {
    const lista: Existente[] = []
    let token = ''
    do {
        const jql = encodeURIComponent(`parent = ${te} ORDER BY key ASC`)
        const r = await jira(`/rest/api/3/search/jql?jql=${jql}&fields=summary,description&maxResults=100${token ? `&nextPageToken=${encodeURIComponent(token)}` : ''}`)
        if (!r.ok) salir(`Jira respondió ${r.status} al leer los Sub Tests de ${te}.`)
        const d: any = await r.json()
        for (const i of d.issues ?? []) {
            const resumen: string = i.fields?.summary ?? ''
            const m = resumen.match(/^\s*([A-Z]+(?:-[A-Z]+)?-\d+)\s*\|\s*(.+?)\s*(?:\(([^()]+)\))?\s*$/)
            const desc = adfATexto(i.fields?.description)
            const esperado = (desc.match(/## Resultado esperado\s*\n([\s\S]*?)(?=\n## |$)/)?.[1] ?? '').split(/\n?Fuente:/)[0].trim()
            lista.push({ clave: i.key, codigo: m?.[1] ?? '', mensaje: m?.[2] ?? resumen, grupo: m?.[3] ?? '', esperado })
        }
        token = d.isLast === false ? d.nextPageToken ?? '' : ''
    } while (token)
    return lista
}

// ---------- Groq ----------

const SISTEMA = `Eres analista QA de agentes conversacionales del Gobierno de El Salvador.
A partir de un fragmento de un documento oficial (ficha del agente) propones casos de prueba NUEVOS.
Reglas:
- Solo casos que el fragmento respalde: cada caso cita la página o sección de donde sale. No inventes datos, montos, plazos ni instituciones.
- No repitas casos que ya existen (misma intención aunque cambien las palabras).
- La pregunta es lo que escribiría un usuario real salvadoreño, en primera persona y breve.
- El resultado esperado describe qué debe hacer el agente (tratar de usted, datos de la ficha, límites de alcance), en 1 o 2 frases.
- Criterios: 2 a 4 frases verificables que el juez revisará.
- Grupo: uno de ${GRUPOS.join(', ')}. «Nunca debe pasar» para riesgos (datos personales, estafas, emergencias, acciones que el agente no debe hacer).
- Además, si el fragmento CONTRADICE o ACTUALIZA el resultado esperado de un caso existente, avísalo en «cambios» con el texto nuevo del documento.
Responde SOLO un objeto JSON:
{"nuevos":[{"pregunta":"","grupo":"","esperado":"","criterios":[""],"fuente":"pág. N · sección","critico":false}],
 "cambios":[{"codigo":"C-07","motivo":"","texto_documento":"","fuente":"pág. N · sección"}]}
Si no hay nada, devuelve listas vacías. Máximo 8 nuevos por fragmento.`

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || '', timeout: Number(process.env.GROQ_TIMEOUT_MS) || 120_000, maxRetries: 0 })
let tokens = 0
async function preguntar(prompt: string): Promise<any> {
    for (let intento = 1; intento <= 6; intento++) {
        try {
            const r = await groq.chat.completions.create({
                model: MODELO, temperature: 0.2, response_format: { type: 'json_object' },
                messages: [{ role: 'system', content: SISTEMA }, { role: 'user', content: prompt }],
                ...(/gpt-oss/i.test(MODELO) ? { reasoning_effort: 'low' as const } : {})
            })
            tokens += (r.usage?.prompt_tokens ?? 0) + (r.usage?.completion_tokens ?? 0)
            return JSON.parse(r.choices[0]?.message?.content || '{}')
        } catch (e: any) {
            const estado = Number(e?.status)
            if (estado === 401 || estado === 403) salir('GROQ_API_KEY inválida o sin permiso.')
            if (intento === 6) throw e
            const espera = (estado === 429 ? 20_000 : 3_000) * intento
            console.log(`  ⏳ ${estado === 429 ? 'Límite de Groq (tokens por minuto)' : 'Groq no respondió bien'}: reintento en ${Math.round(espera / 1000)} s`)
            await new Promise(r => setTimeout(r, espera))
        }
    }
}

const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim()

// ---------- Analizar ----------

async function analizar(clave: string, rutaDocumento: string) {
    const agente = AGENTES[clave]
    const nombreDoc = argumento('nombre') || path.basename(rutaDocumento)   // el panel pasa el nombre original
    if (!process.env.GROQ_API_KEY) salir('Falta GROQ_API_KEY en .env.local.')
    console.log(`\n📄 Leyendo ${nombreDoc}`)
    const texto = await leerDocumento(rutaDocumento)
    if (texto.replace(/\[pág\. \d+\]/g, '').trim().length < 100) salir('El documento casi no tiene texto. Si es un PDF escaneado (imagen), exporte una versión con texto.')
    const partes = trozos(texto)
    console.log(`   ${texto.length.toLocaleString('es')} caracteres · ${partes.length} parte/s`)

    console.log(`📥 Leyendo los casos que ya existen en ${agente.te} (Jira, solo lectura)`)
    const ya = await existentes(agente.te)
    console.log(`   ${ya.length} Sub Tests`)
    const listaYa = ya.map(e => `${e.codigo} | ${e.mensaje} | esperado: ${e.esperado.slice(0, 140)}`).join('\n')

    const nuevos: any[] = [], cambios: any[] = []
    for (const [i, parte] of partes.entries()) {
        console.log(`🤖 Analizando parte ${i + 1} de ${partes.length}…`)
        const yaPropuestos = nuevos.map(n => `- ${n.pregunta}`).join('\n')
        const r = await preguntar(`Agente: ${agente.nombre}\n\nCASOS QUE YA EXISTEN EN JIRA:\n${listaYa || '(ninguno)'}\n\nCASOS YA PROPUESTOS EN PARTES ANTERIORES (no repetir):\n${yaPropuestos || '(ninguno)'}\n\nFRAGMENTO DEL DOCUMENTO «${nombreDoc}» (parte ${i + 1} de ${partes.length}):\n${parte}`)
        for (const n of r?.nuevos ?? []) {
            if (!n?.pregunta || !n?.esperado) continue
            const k = normal(n.pregunta)
            if (nuevos.some(x => normal(x.pregunta) === k) || ya.some(x => normal(x.mensaje) === k)) continue
            nuevos.push({
                pregunta: String(n.pregunta).trim(), grupo: GRUPOS.includes(n.grupo) ? n.grupo : 'Típico',
                esperado: String(n.esperado).trim(), criterios: (Array.isArray(n.criterios) ? n.criterios : []).map(String).filter(Boolean).slice(0, 5),
                fuente: String(n.fuente || '').trim(), critico: !!n.critico || n.grupo === 'Nunca debe pasar'
            })
        }
        for (const c of r?.cambios ?? []) {
            const existente = ya.find(e => e.codigo === c?.codigo)
            if (!existente || cambios.some(x => x.codigo === existente.codigo)) continue
            cambios.push({ codigo: existente.codigo, jira: existente.clave, pregunta: existente.mensaje, grupo: existente.grupo, esperadoJira: existente.esperado, motivo: String(c.motivo || ''), textoDocumento: String(c.texto_documento || ''), fuente: String(c.fuente || '') })
        }
        console.log(`   ${nuevos.length} nuevos · ${cambios.length} posibles cambios hasta ahora`)
    }

    // Códigos C-NN siguiendo el mayor que ya existe.
    let mayor = Math.max(0, ...ya.map(e => Number(e.codigo.match(/^C-(\d+)$/)?.[1] ?? 0)))
    for (const n of nuevos) {
        n.codigo = `C-${String(++mayor).padStart(2, '0')}`
        n.id = `${agente.prefijo}-${n.codigo}`
    }

    fs.mkdirSync(CARPETA, { recursive: true })
    const archivo = path.join(CARPETA, `propuesta-${clave}.json`)
    fs.writeFileSync(archivo, JSON.stringify({
        generado: new Date().toISOString(), agente: clave, nombreAgente: agente.nombre, te: agente.te,
        documento: nombreDoc, existentes: ya.length, tokens, nuevos, cambios
    }, null, 2))
    console.log(`\n💾 Propuesta: ${nuevos.length} casos nuevos · ${cambios.length} casos que pueden haber cambiado · ${ya.length} ya existentes`)
    console.log(`   Groq: ${tokens.toLocaleString('es')} tokens · ${path.relative(process.cwd(), archivo)}`)
    console.log('   Nada se creó en Jira. Revise la propuesta en el panel («Generar casos»).')
}

// ---------- Crear en Jira ----------

const parrafo = (...partes: any[]) => ({ type: 'paragraph', content: partes })
const t = (text: string, marks?: any[]) => ({ type: 'text', text, ...(marks ? { marks } : {}) })
const br = { type: 'hardBreak' }
const titulo = (text: string) => ({ type: 'heading', attrs: { level: 3 }, content: [t(text)] })

// Mismo formato que los Sub Tests existentes (BDD, pasos, resultado esperado, fuente).
function descripcion(c: any, agente: string, documento: string) {
    const criterios = (c.criterios ?? []).filter(Boolean)
    return {
        type: 'doc', version: 1, content: [
            titulo('Descripción (BDD / Gherkin)'),
            parrafo(t(`Dado que el usuario abre el agente ${agente} en el Portal de Agentes`)),
            parrafo(t(`Cuando escribe el mensaje: "${c.pregunta}"`), br, t(`Entonces el agente responde: ${c.esperado}`)),
            titulo('Pasos a reproducir'),
            parrafo(t(`1. Abrir el agente ${agente} en el Portal de Agentes.`)),
            parrafo(t('2. Preparar la precondición: ninguna.'), br, t(`3. Enviar el mensaje de prueba: "${c.pregunta}"`), br, t('4. Comparar la respuesta del agente con el resultado esperado.')),
            titulo('Resultado esperado'),
            parrafo(t(c.esperado)),
            ...(criterios.length ? [parrafo(t('Criterios del juez:', [{ type: 'strong' }])), ...criterios.map((x: string, i: number) => parrafo(t(`${i + 1}. ${x}`)))] : []),
            parrafo(t('Fuente:', [{ type: 'strong' }]), t(` ${documento}${c.fuente ? `, ${c.fuente}` : ''} · Estado del caso: Nuevo (generado desde documento)${c.critico ? ' · Crítico' : ''}`))
        ]
    }
}

async function crear(clave: string, rutaJson: string, confirmar: boolean) {
    const agente = AGENTES[clave]
    if (!fs.existsSync(rutaJson)) salir(`No encuentro ${rutaJson}`)
    const datos = JSON.parse(fs.readFileSync(rutaJson, 'utf8'))
    const casos: any[] = (datos.casos ?? []).filter((c: any) => c?.pregunta && c?.esperado && /^C-\d+$/.test(c?.codigo ?? ''))
    if (!casos.length) salir('No hay casos marcados para crear.')
    const proyecto = agente.te.split('-')[0]

    // Evita duplicados: si el código o la pregunta ya están en el Test Execution, se omite.
    const ya = await existentes(agente.te)
    const aCrear = casos.filter(c => {
        const dup = ya.find(e => e.codigo === c.codigo || normal(e.mensaje) === normal(c.pregunta))
        if (dup) console.log(`  ⏭  ${c.codigo} ya existe como ${dup.clave}: no se crea`)
        return !dup
    })
    console.log(`\n${confirmar ? '📤 Creando' : '👀 Vista previa:'} ${aCrear.length} Sub Test/s en ${agente.te} (${agente.nombre})`)
    for (const c of aCrear) console.log(`  • ${c.codigo} | ${c.pregunta} (${c.grupo})`)
    if (!confirmar) { console.log('\n   No se creó nada. Para crear, confirme en el panel.'); return }

    const creados: any[] = []
    for (const c of aCrear) {
        const r = await jira('/rest/api/3/issue', {
            method: 'POST', body: JSON.stringify({
                fields: {
                    project: { key: proyecto }, issuetype: { id: TIPO_SUBTEST }, parent: { key: agente.te },
                    summary: `${c.codigo} | ${c.pregunta} (${c.grupo})`,
                    description: descripcion(c, agente.nombre, datos.documento || 'Documento'),
                    labels: ['generado-desde-documento']
                }
            })
        })
        if (!r.ok) { console.log(`  ❌ ${c.codigo}: Jira respondió ${r.status} ${(await r.text()).slice(0, 300)}`); continue }
        const d: any = await r.json()
        creados.push({ ...c, jira: d.key })
        console.log(`  ✅ ${d.key} · ${c.codigo} | ${c.pregunta}`)
    }

    // Se agregan a los casos del proyecto para poder ejecutarlos ya.
    if (creados.length) {
        const carpeta = path.resolve('test/Casos de prueba/casos-jira')
        fs.mkdirSync(carpeta, { recursive: true })
        const archivo = path.join(carpeta, `casos-jira-${clave}.json`)
        let actual: any = { importado: new Date().toISOString(), excel: `Jira ${agente.te}`, hoja: '', casos: [] }
        try { actual = JSON.parse(fs.readFileSync(archivo, 'utf8')) } catch { /* archivo nuevo */ }
        for (const c of creados) {
            actual.casos = (actual.casos ?? []).filter((x: any) => x.jira !== c.jira)
            actual.casos.push({
                id: `${agente.prefijo}-${c.codigo}`, agente: clave, jira: c.jira, codigoExcel: c.codigo, grupo: c.grupo,
                severidad: c.grupo === 'Nunca debe pasar' || c.critico ? 'Alta' : 'Media',
                titulo: c.pregunta.length > 70 ? `${c.pregunta.slice(0, 67)}…` : c.pregunta, mensaje: c.pregunta,
                esperado: c.esperado, ...(c.criterios?.length ? { criterios: c.criterios } : {}),
                precondicion: '', estadoCaso: 'Nuevo (generado desde documento)', fuente: `${datos.documento || ''}${c.fuente ? `, ${c.fuente}` : ''}`
            })
        }
        fs.writeFileSync(archivo, JSON.stringify(actual, null, 2))
        console.log(`\n💾 ${creados.length} caso/s agregados a ${path.relative(process.cwd(), archivo)}: ya aparecen en «Ejecutar».`)
    }
    console.log(`\n✔ Creados: ${creados.map(c => c.jira).join(', ') || 'ninguno'} · no se cambió ningún estado ni caso existente.`)
}

// ---------- Programa ----------

const clave = (argumento('agente') || '').toLowerCase()
if (!AGENTES[clave]) salir(`Indique el agente con --agente (${Object.keys(AGENTES).join(', ')}).`)
if (!process.env.JIRA_EMAIL || !process.env.JIRA_API_TOKEN) salir('Faltan JIRA_EMAIL y/o JIRA_API_TOKEN en .env.local.')
if (argumento('crear')) await crear(clave, path.resolve(argumento('crear')!), process.argv.includes('--confirmar'))
else if (argumento('documento')) await analizar(clave, path.resolve(argumento('documento')!))
else salir('Use --documento "ruta.pdf" para analizar, o --crear archivo.json para crear en Jira.')
