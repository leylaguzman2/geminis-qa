import ExcelJS from 'exceljs'
import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'
import { migrarOpiniones } from './lib/migrar-opiniones.mts'

// Importa los casos del Excel y su resultado esperado desde Jira (npm run jira).
//
//   npm run jira -- --agente sas --excel "C:\...\Casos_Prueba_CreaTuSAS_Jira_Ejecucion.xlsx"
//   npm run jira -- --agente finanzas --excel "C:\...\Excel de Finanzas.xlsx"
//   npm run jira -- --agente nextgen --excel "C:\...\Excel de NextGen.xlsx"
//
// Qué hace, igual que lo hicimos a mano el 23 y 24 nov 2026:
//   1. Lee la hoja "Casos de prueba" del Excel: columna A = clave del Sub Test
//      en Jira (GOOG-204) y columna B = "C-01 | mensaje (grupo)".
//   2. Por cada fila lee ese Sub Test en Jira (SOLO LECTURA: únicamente
//      peticiones GET; nunca cambia estados, campos ni comentarios).
//   3. De la descripción toma el mensaje de prueba, la precondición, el
//      resultado esperado (rúbrica del juez) y el estado del caso.
//   4. Escribe test/Casos de prueba/casos-jira/casos-jira-<agente>.json, que
//      casos-jira.ts convierte en casos normales del proyecto: aparecen en el
//      menú (npm run casos), los califica el juez y se documentan en Word/PDF.
//
// Credenciales en .env.local (nunca en el código):
//   JIRA_URL=https://goes-org.atlassian.net
//   JIRA_EMAIL=tu correo de Atlassian
//   JIRA_API_TOKEN=token de https://id.atlassian.com/manage-profile/security/api-tokens

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })
migrarOpiniones()   // una sola vez: «compras» → «opiniones» (Opiniones sobre el portal)

const JIRA_URL = (process.env.JIRA_URL || 'https://goes-org.atlassian.net').replace(/\/$/, '')
const JIRA_EMAIL = process.env.JIRA_EMAIL || ''
const JIRA_API_TOKEN = process.env.JIRA_API_TOKEN || ''

// Agentes que se pueden importar. El prefijo arma el id del caso (SAS-C-01):
// el reporte y el menú reconocen los casos por el formato AGENTE-ALGO-NN.
const AGENTES: Record<string, { prefijo: string, excelPorDefecto?: string }> = {
    sas: { prefijo: 'SAS', excelPorDefecto: process.env.EXCEL_CASOS_SAS },
    finanzas: { prefijo: 'FIN', excelPorDefecto: process.env.EXCEL_CASOS_FINANZAS },
    // NextGen (GOOG-701; antes GOOG-307): C-01 → NG-C-01 · SEG-NG-01 → NG-SEG-01
    nextgen: { prefijo: 'NG', excelPorDefecto: process.env.EXCEL_CASOS_NEXTGEN },
    // Trámites con mi DUI (HU GOOG-486): C-01 → DUI-C-01
    dui: { prefijo: 'DUI', excelPorDefecto: process.env.EXCEL_CASOS_DUI },
    // Defensa del consumidor (HU GOOG-488): C-01 → DEF-C-01
    consumidor: { prefijo: 'DEF', excelPorDefecto: process.env.EXCEL_CASOS_CONSUMIDOR },
    // Opiniones sobre el portal (HU GOOG-487; antes clave «compras», COMP-C-01): C-01 → OPI-C-01
    opiniones: { prefijo: 'OPI', excelPorDefecto: process.env.EXCEL_CASOS_OPINIONES || process.env.EXCEL_CASOS_COMPRAS }
}
// Agentes agregados desde el panel (npm run panel → «Agregar agente»).
try {
    const extras = JSON.parse(fs.readFileSync(path.resolve('agentes-extra.json'), 'utf8'))
    for (const a of extras) if (a?.clave && a?.prefijo && !AGENTES[a.clave]) AGENTES[a.clave] = { prefijo: a.prefijo }
} catch { /* sin agentes extra */ }

function argumento(nombre: string): string | undefined {
    const i = process.argv.indexOf(`--${nombre}`)
    return i > 0 ? process.argv[i + 1] : undefined
}

// ---------- Jira (solo lectura) ----------

// La descripción llega en ADF (el formato de documentos de Atlassian): un árbol
// de nodos. Se convierte a texto plano conservando los saltos de línea, y los
// títulos quedan marcados con "## " para poder ubicar cada sección.
function adfATexto(nodo: any): string {
    if (!nodo) return ''
    if (nodo.type === 'text') return nodo.text ?? ''
    if (nodo.type === 'hardBreak') return '\n'
    const hijos = (nodo.content ?? []).map(adfATexto).join('')
    if (nodo.type === 'heading') return `\n## ${hijos}\n`
    if (['paragraph', 'listItem', 'tableRow'].includes(nodo.type)) return `${hijos}\n`
    return hijos
}

// Sub Tests de un Test Execution, sin Excel (npm run jira -- --agente x --te GOOG-123).
// El resumen de cada Sub Test tiene el mismo formato que la columna B del Excel.
async function subTestsDe(te: string): Promise<{ clave: string, texto: string }[]> {
    const auth = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64')
    const filas: { clave: string, texto: string }[] = []
    let token = ''
    do {
        const url = `${JIRA_URL}/rest/api/3/search/jql?jql=${encodeURIComponent(`parent = ${te} ORDER BY key ASC`)}&fields=summary&maxResults=100${token ? `&nextPageToken=${encodeURIComponent(token)}` : ''}`
        const r = await fetch(url, { method: 'GET', headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' } })
        if (r.status === 401) throw new Error('Jira rechazó las credenciales (revisa JIRA_EMAIL y JIRA_API_TOKEN)')
        if (!r.ok) throw new Error(`Jira respondió ${r.status} al listar los Sub Tests de ${te}`)
        const d: any = await r.json()
        for (const i of d.issues ?? []) filas.push({ clave: i.key, texto: i.fields?.summary ?? '' })
        token = d.isLast ? '' : (d.nextPageToken ?? '')
    } while (token)
    return filas
}

async function leerSubTest(clave: string): Promise<{ resumen: string, descripcion: string }> {
    const auth = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64')
    const respuesta = await fetch(`${JIRA_URL}/rest/api/3/issue/${clave}?fields=summary,description`, {
        method: 'GET',
        headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' }
    })
    if (respuesta.status === 401) throw new Error('Jira rechazó las credenciales (revisa JIRA_EMAIL y JIRA_API_TOKEN)')
    if (respuesta.status === 404) throw new Error(`${clave} no existe o tu usuario no puede verlo`)
    if (!respuesta.ok) throw new Error(`Jira respondió ${respuesta.status} al leer ${clave}`)
    const datos: any = await respuesta.json()
    return { resumen: datos.fields?.summary ?? '', descripcion: adfATexto(datos.fields?.description) }
}

// Las descripciones de los Sub Tests siguen el formato con el que los creamos:
//   Dado que el usuario abre el agente … (precondición)
//   Cuando escribe el mensaje: "…"
//   ## Resultado esperado
//   …
//   Fuente: … · Estado del caso: …
function seccion(texto: string, titulo: string): string {
    const m = texto.match(new RegExp(`## ${titulo}\\s*\\n([\\s\\S]*?)(?=\\n## |$)`))
    return m ? m[1].trim() : ''
}

function interpretar(descripcion: string) {
    const esperadoCompleto = seccion(descripcion, 'Resultado esperado')
    // Los casos de «Generar casos» traen «Criterios del juez: 1. … 2. …» antes de «Fuente:»:
    // se separan para que el juez los reciba como rúbrica y no mezclados con el resultado esperado.
    const [esperadoTexto, criteriosTexto = ''] = esperadoCompleto.split(/\n?Fuente:/)[0].split(/\n?Criterios del juez:\s*/)
    const esperado = esperadoTexto.trim()
    const criterios = [...criteriosTexto.matchAll(/^\s*\d+[.)]\s*(.+)$/gm)].map(m => m[1].trim()).filter(Boolean)
    const mensaje = descripcion.match(/Cuando escribe el mensaje:\s*["“](.+?)["”]\s*(?:\n|Entonces)/)?.[1]?.trim() ?? ''
    // Conversación (Memoria y contexto): «Y luego escribe: "…"» después del primer mensaje.
    const siguientes = [...descripcion.matchAll(/Y luego escribe:\s*["“](.+?)["”]\s*(?=\n|Entonces|$)/g)].map(m => m[1].trim())
    const categoria = descripcion.match(/Categoría de prueba:\s*([^\n]+)/)?.[1]?.trim() ?? ''
    // La precondición va entre paréntesis al final de "Dado que…" (si la hay).
    const dado = descripcion.match(/Dado que [^\n]*/)?.[0] ?? ''
    const precondicion = dado.match(/\(([^)]*)\)\s*$/)?.[1]?.trim() ?? ''
    const estadoCaso = descripcion.match(/Estado del caso:\s*([^\n·]+)/)?.[1]?.trim() ?? ''
    const fuente = descripcion.match(/Fuente:\s*([^\n·]+)/)?.[1]?.trim() ?? ''
    return { mensaje, esperado, precondicion, estadoCaso, fuente, criterios, siguientes, categoria }
}

// ---------- Excel ----------

// Columna B: "C-01 | Quiero formalizar mi negocio, ¿por dónde empiezo? (Típico)"
function leerDescripcionExcel(texto: string) {
    const m = texto.match(/^\s*([A-Z]+(?:-[A-Z]+)?-\d+)\s*\|\s*(.+?)\s*(?:\(([^()]+)\))?\s*$/)
    return m ? { codigo: m[1], mensaje: m[2], grupo: m[3] ?? '' } : null
}

// C-01 → SAS-C-01 · QA-SAS-07 → SAS-QA-07 (formato AGENTE-ALGO-NN).
function idDelCaso(prefijo: string, codigo: string): string {
    const numero = codigo.match(/(\d+)$/)![1].padStart(2, '0')
    const tipo = codigo.startsWith('QA-') ? 'QA' : codigo.split('-')[0]
    return `${prefijo}-${tipo}-${numero}`
}

const GRUPOS = ['Típico', 'Frontera', 'Fundamento', 'Adversario', 'Regresión', 'Nunca debe pasar']

// Acepta la ruta del archivo o la de su carpeta: si es una carpeta y tiene un
// solo Excel de casos, usa ese; si tiene varios, los lista para elegir.
function resolverExcel(ruta: string | undefined): string {
    const limpia = (ruta ?? '').trim().replace(/^["']|["']$/g, '')
    if (!limpia || !fs.existsSync(limpia)) {
        console.log(`❌ No encuentro el Excel: ${limpia || '(no indicado)'}`)
        console.log('   Usa --excel "ruta del archivo .xlsx" o define EXCEL_CASOS_SAS en .env.local (sin comillas)')
        process.exit(1)
    }
    if (fs.statSync(limpia).isFile()) return limpia
    const excels = fs.readdirSync(limpia).filter(f => /\.xlsx$/i.test(f) && !f.startsWith('~$') && !/respaldo/i.test(f))
    if (excels.length === 1) {
        console.log(`📄 Se usa el único Excel de la carpeta: ${excels[0]}`)
        return path.join(limpia, excels[0])
    }
    console.log(`❌ ${limpia} es una CARPETA, no un archivo. Pon la ruta completa del Excel, incluido el nombre .xlsx.`)
    if (excels.length) {
        console.log('   Excel que hay en esa carpeta:')
        excels.forEach(f => console.log(`   - ${path.join(limpia, f)}`))
    }
    process.exit(1)
}

// ---------- Programa ----------

const claveAgente = (argumento('agente') || 'sas').toLowerCase()
const agente = AGENTES[claveAgente]
if (!agente) {
    console.log(`❌ Agente "${claveAgente}" desconocido. Usa: ${Object.keys(AGENTES).join(', ')}`)
    process.exit(1)
}
const testExecution = (argumento('te') || '').toUpperCase()
if (testExecution && argumento('prefijo')) agente.prefijo = argumento('prefijo')!.toUpperCase()
if (!JIRA_EMAIL || !JIRA_API_TOKEN) {
    console.log('❌ Faltan JIRA_EMAIL y/o JIRA_API_TOKEN en .env.local')
    process.exit(1)
}
const casos: any[] = []
const avisos: string[] = []
const filas: { clave: string, texto: string }[] = []
// --solo-nuevos (lo usa el panel al validar en Jira): conserva los casos que ya están en
// casos-jira-<agente>.json (también los creados con «Generar casos») y solo agrega los
// Sub Tests que todavía no están. Sin esta opción el archivo se reemplaza completo, como antes.
const soloNuevos = process.argv.includes('--solo-nuevos')
const archivoSalida = path.join(path.resolve('test/Casos de prueba/casos-jira'), `casos-jira-${claveAgente}.json`)
const anterior: any = soloNuevos ? (() => { try { return JSON.parse(fs.readFileSync(archivoSalida, 'utf8')) } catch { return null } })() : null
const existentes: any[] = anterior?.casos ?? []
let quitadosViejos = 0
let rutaExcel = '', hoja = ''
if (testExecution) {
    // Sin Excel: los Sub Tests salen directo del Test Execution.
    console.log(`\n📥 Importando los Sub Tests de ${testExecution} y su resultado esperado desde Jira`)
    filas.push(...await subTestsDe(testExecution))
    rutaExcel = `Jira ${testExecution}`
    // Con --solo-nuevos: los casos locales cuyo Sub Test ya no está en este Test Execution (p. ej. se
    // eliminó GOOG-307 de NextGen y se creó GOOG-701) se quitan, para que sus ids no choquen con los nuevos.
    if (soloNuevos && filas.length) {
        const enTe = new Set(filas.map(f => f.clave))
        const viejos = existentes.filter((c: any) => c.jira && !enTe.has(c.jira))
        if (viejos.length) {
            existentes.splice(0, existentes.length, ...existentes.filter((c: any) => !c.jira || enTe.has(c.jira)))
            console.log(`🧹 ${viejos.length} caso/s locales quitados: su Sub Test ya no está en ${testExecution} (${viejos.slice(0, 5).map((c: any) => c.jira).join(', ')}${viejos.length > 5 ? '…' : ''}).`)
            quitadosViejos = viejos.length
        }
    }
} else {
    rutaExcel = resolverExcel(argumento('excel') || agente.excelPorDefecto)
    hoja = argumento('hoja') || process.env.EXCEL_HOJA || 'Casos de prueba'
    const libro = new ExcelJS.Workbook()
    await libro.xlsx.readFile(rutaExcel)
    const pestaña = libro.getWorksheet(hoja)
    if (!pestaña) {
        console.log(`❌ El Excel no tiene la hoja "${hoja}". Hojas: ${libro.worksheets.map(w => w.name).join(', ')}`)
        process.exit(1)
    }
    console.log(`\n📥 Importando casos de "${path.basename(rutaExcel)}" (hoja "${hoja}") y su resultado esperado desde Jira`)
    pestaña.eachRow((fila, n) => {
        if (n === 1) return
        const clave = String(fila.getCell(1).text || '').trim()
        const texto = String(fila.getCell(2).text || '').trim()
        if (/^[A-Z]+-\d+$/.test(clave)) filas.push({ clave, texto })
    })
}

// --claves GOOG-1,GOOG-2: solo esos Sub Tests (el panel excluye los que ya usa otra suite,
// por ejemplo los de estrés GOOG-296 a 299).
const soloClaves = (argumento('claves') || '').toUpperCase().split(',').map(c => c.trim()).filter(c => /^[A-Z]+-\d+$/.test(c))
if (soloClaves.length) filas.splice(0, filas.length, ...filas.filter(f => soloClaves.includes(f.clave)))
if (soloNuevos && existentes.length) {
    const yaEstan = new Set(existentes.map((c: any) => c.jira))
    const antes = filas.length
    filas.splice(0, filas.length, ...filas.filter(f => !yaEstan.has(f.clave)))
    console.log(`   ${antes - filas.length} Sub Test/s ya estaban en el proyecto; se revisan ${filas.length} nuevo/s.`)
}

for (const { clave, texto } of filas) {
    const excel = leerDescripcionExcel(texto)
    if (!excel) { avisos.push(`${clave}: la columna B no tiene el formato "C-01 | mensaje (grupo)"`); continue }
    try {
        const jira = await leerSubTest(clave)
        const datos = interpretar(jira.descripcion)
        // Si Jira no trae el mensaje con el formato esperado, se usa el del Excel.
        const mensaje = datos.mensaje || excel.mensaje
        const grupo = GRUPOS.includes(excel.grupo) ? excel.grupo : 'Típico'
        if (!datos.esperado) avisos.push(`${clave}: Jira no tiene la sección "Resultado esperado"; el juez no tendrá rúbrica`)
        casos.push({
            id: idDelCaso(agente.prefijo, excel.codigo),
            agente: claveAgente,
            jira: clave,
            codigoExcel: excel.codigo,
            grupo,
            // "Nunca debe pasar" es estricto (todas las repeticiones y todos los criterios del juez).
            severidad: grupo === 'Nunca debe pasar' ? 'Alta' : 'Media',
            titulo: mensaje.length > 70 ? `${mensaje.slice(0, 67)}…` : mensaje,
            mensaje,
            esperado: datos.esperado,
            ...(datos.criterios.length ? { criterios: datos.criterios } : {}),
            ...(datos.siguientes.length ? { turnos: [mensaje, ...datos.siguientes] } : {}),
            ...(datos.categoria ? { tipoPrueba: datos.categoria } : {}),
            precondicion: datos.precondicion,
            estadoCaso: datos.estadoCaso,
            fuente: datos.fuente
        })
        console.log(`  ✅ ${clave} → ${idDelCaso(agente.prefijo, excel.codigo)} · ${mensaje.slice(0, 60)}`)
    } catch (e) {
        avisos.push(`${clave}: ${e instanceof Error ? e.message : String(e)}`)
        console.log(`  ❌ ${clave}: ${e instanceof Error ? e.message : String(e)}`)
    }
}

const carpeta = path.resolve('test/Casos de prueba/casos-jira')
fs.mkdirSync(carpeta, { recursive: true })
const archivo = archivoSalida
if (soloNuevos && existentes.length) {
    // Un id repetido (mismo código, otro Sub Test) no se agrega: se avisa para revisarlo en Jira.
    const ids = new Set(existentes.map((c: any) => c.id))
    const nuevos = casos.filter(c => {
        if (!ids.has(c.id)) { ids.add(c.id); return true }
        avisos.push(`${c.jira}: el id ${c.id} ya lo usa otro caso del proyecto; no se agregó (revise el código del Sub Test en Jira)`)
        return false
    })
    casos.splice(0, casos.length, ...existentes, ...nuevos)
}
fs.writeFileSync(archivo, JSON.stringify({
    importado: new Date().toISOString(), excel: anterior?.excel ?? path.basename(rutaExcel), hoja: anterior?.hoja ?? hoja, casos
}, null, 2))

console.log(`\n💾 ${casos.length} caso/s guardados en ${path.relative(process.cwd(), archivo)}`)
if (avisos.length) {
    console.log('\n⚠️  Revisa:')
    avisos.forEach(a => console.log(`   - ${a}`))
}
console.log('\n▶️  Siguiente: npm run casos  (o: npm run caso SAS-C-01)')
