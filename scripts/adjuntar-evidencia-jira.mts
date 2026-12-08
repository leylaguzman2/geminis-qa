import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'

// Adjunta en Jira el PDF de evidencia de los casos que PASARON (npm run jira:evidencia).
//
//   npm run jira:evidencia                          ← solo muestra qué haría (no toca Jira)
//   npm run jira:evidencia -- --confirmar           ← lo hace de verdad
//   npm run jira:evidencia -- --agente finanzas     ← solo un agente (sas | finanzas | nextgen)
//   npm run jira:evidencia -- --caso FIN-C-01       ← solo un caso
//   npm run jira:evidencia -- --estres              ← solo las pruebas de estrés (SAS/FIN/NG-EST-…)
//   npm run jira:evidencia -- --casos FIN-C-01,FIN-C-07   ← solo esos casos (lo usa el panel)
//   npm run jira:evidencia -- --estados "PASADO,CON ERROR"   ← también los CON ERROR (por defecto solo PASADO)
//   npm run jira:evidencia -- --json archivo.json   ← guarda la vista previa en JSON (lo usa el panel;
//                                                      lee en Jira qué adjuntos ya existen, sin modificar nada)
//
// Qué hace, por cada caso cuyo ÚLTIMO resultado es PASADO y viene de Jira:
//   1. Busca su PDF en la carpeta de resultados (RESULTADOS_DIR), la ruta
//      exacta que guarda historial.json.
//   2. Lo sube como adjunto al Sub Test de ese caso (GOOG-204, GOOG-249…).
//   3. Agrega un comentario con la fecha, la nota del juez y el enlace al PDF.
//
// Qué NO hace, nunca:
//   - No cambia estados (ni del Sub Test ni del Test Execution GOOG-203/248/307).
//   - No edita campos, descripciones ni comentarios existentes.
//   - No sube Word, capturas ni otros archivos: solo el PDF.
//   - No repite: si el Sub Test ya tiene un adjunto con el mismo nombre, lo salta.
//
// Credenciales en .env.local (nunca en el código): JIRA_URL, JIRA_EMAIL, JIRA_API_TOKEN.

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

const JIRA_URL = (process.env.JIRA_URL || 'https://goes-org.atlassian.net').replace(/\/$/, '')
const JIRA_EMAIL = process.env.JIRA_EMAIL || ''
const JIRA_API_TOKEN = process.env.JIRA_API_TOKEN || ''
const CARPETA = path.resolve(process.env.RESULTADOS_DIR || 'resultados')

const PREFIJOS: Record<string, string> = { sas: 'SAS-', finanzas: 'FIN-', nextgen: 'NG-', dui: 'DUI-', consumidor: 'DEF-', compras: 'COMP-', login: 'PORTAL-LOGIN-' }

function argumento(nombre: string): string | undefined {
    const i = process.argv.indexOf(`--${nombre}`)
    return i > 0 ? process.argv[i + 1] : undefined
}
const CONFIRMAR = process.argv.includes('--confirmar')
const AGENTE = argumento('agente')?.toLowerCase()
const CASO = argumento('caso')?.toUpperCase()
const SOLO_ESTRES = process.argv.includes('--estres')
const CASOS = argumento('casos')?.toUpperCase().split(',').map(c => c.trim()).filter(Boolean)
const JSON_SALIDA = argumento('json')
// Qué últimos resultados se pueden subir: por defecto solo PASADO; el panel también ofrece CON ERROR
// (y el usuario elige cuáles).
const ESTADOS: string[] = (argumento('estados') ?? 'PASADO').toUpperCase().split(',').map(e => e.trim()).filter(e => e === 'PASADO' || e === 'CON ERROR')

interface Entrada {
    fecha: string, id: string, titulo: string, agente: string, refSuite?: string,
    estado: string, archivo: string, nota?: number, repeticiones?: string, juez?: string, errores?: string[]
}

// ---------- Qué casos ----------

const historialRuta = path.join(CARPETA, 'historial.json')
if (!fs.existsSync(historialRuta)) {
    console.log(`❌ No encuentro ${historialRuta}. Revisa RESULTADOS_DIR en .env.local.`)
    process.exit(1)
}
if (AGENTE && !PREFIJOS[AGENTE]) {
    console.log(`❌ Agente desconocido: ${AGENTE}. Usa sas, finanzas, nextgen, dui, consumidor, compras o login.`)
    process.exit(1)
}

const historial: Entrada[] = JSON.parse(fs.readFileSync(historialRuta, 'utf8'))
const ultimo = new Map<string, Entrada>()
for (const e of historial) {
    const previa = ultimo.get(e.id)
    if (!previa || e.fecha >= previa.fecha) ultimo.set(e.id, e)
}

const pendientes = [...ultimo.values()]
    .filter((e) => ESTADOS.includes(e.estado))
    .filter((e) => /^Jira GOOG-\d+/.test(e.refSuite ?? ''))
    .filter((e) => !AGENTE || e.id.startsWith(PREFIJOS[AGENTE]))
    .filter((e) => !CASO || e.id === CASO)
    .filter((e) => !CASOS || CASOS.includes(e.id))
    .filter((e) => !SOLO_ESTRES || /-EST-/.test(e.id))
    .sort((a, b) => a.id.localeCompare(b.id, 'es', { numeric: true }))
    .map((e) => {
        const clave = e.refSuite!.match(/^Jira (GOOG-\d+)/)![1]
        const pdf = path.join(CARPETA, ...`${e.archivo}.pdf`.split('/'))
        return { e, clave, pdf, nombre: path.basename(pdf) }
    })

if (CASOS) {
    const faltan = CASOS.filter(c => !pendientes.some(p => p.e.id === c))
    if (faltan.length) console.log(`⚠️  Sin evidencia ${ESTADOS.join(' o ')} de Jira (no se suben): ${faltan.join(', ')}`)
}
console.log(`\n📋 Casos de Jira cuyo último resultado es ${ESTADOS.join(' o ')}: ${pendientes.length}${AGENTE ? ` (${AGENTE})` : ''}${CASO ? ` (${CASO})` : ''}${SOLO_ESTRES ? ' (pruebas de estrés)' : ''}`)
if (!pendientes.length && !JSON_SALIDA) process.exit(0)
console.log(CONFIRMAR
    ? '🚀 Modo real: se subirá el PDF y se agregará un comentario en cada Sub Test. No se cambia ningún estado.\n'
    : '👀 Modo prueba: no se toca Jira. Para hacerlo de verdad agrega  -- --confirmar\n')

// ---------- Jira ----------

if (CONFIRMAR && (!JIRA_EMAIL || !JIRA_API_TOKEN)) {
    console.log('❌ Faltan JIRA_EMAIL o JIRA_API_TOKEN en .env.local.')
    process.exit(1)
}
const auth = `Basic ${Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64')}`

// Vista previa para el panel: qué se subiría y qué ya está en Jira (solo lectura).
if (JSON_SALIDA) {
    const filas = []
    for (const { e, clave, pdf, nombre } of pendientes) {
        let estado = fs.existsSync(pdf) ? 'listo' : 'sin-pdf', detalle = ''
        if (estado === 'listo' && JIRA_EMAIL && JIRA_API_TOKEN) {
            try { if ((await adjuntosActuales(clave)).includes(nombre)) estado = 'ya-subido' } catch (error) { detalle = (error as Error).message }
        }
        filas.push({ id: e.id, titulo: e.titulo, agente: e.agente, resultado: e.estado, jira: clave, fecha: e.fecha, nota: e.nota ?? null, repeticiones: e.repeticiones ?? '', motivo: e.estado !== 'PASADO' ? (e.errores?.[0] ?? '') : '', pdf: nombre, archivo: `${e.archivo}.pdf`, estado, detalle })
    }
    fs.writeFileSync(path.resolve(JSON_SALIDA), JSON.stringify({ generado: new Date().toISOString(), filas }, null, 2))
    console.log(`💾 Vista previa: ${filas.length} caso/s · ${filas.filter(f => f.estado === 'listo').length} listos para subir · ${filas.filter(f => f.estado === 'ya-subido').length} ya en Jira · ${filas.filter(f => f.estado === 'sin-pdf').length} sin PDF`)
    process.exit(0)
}

async function adjuntosActuales(clave: string): Promise<string[]> {
    const r = await fetch(`${JIRA_URL}/rest/api/3/issue/${clave}?fields=attachment`, {
        headers: { Authorization: auth, Accept: 'application/json' }
    })
    if (!r.ok) throw new Error(`no pude leer ${clave} (${r.status} ${r.statusText})`)
    const datos: any = await r.json()
    return (datos.fields?.attachment ?? []).map((a: any) => a.filename)
}

async function subirPdf(clave: string, ruta: string, nombre: string): Promise<void> {
    const formulario = new FormData()
    formulario.append('file', new Blob([fs.readFileSync(ruta)], { type: 'application/pdf' }), nombre)
    const r = await fetch(`${JIRA_URL}/rest/api/3/issue/${clave}/attachments`, {
        method: 'POST',
        headers: { Authorization: auth, Accept: 'application/json', 'X-Atlassian-Token': 'no-check' },
        body: formulario
    })
    if (!r.ok) throw new Error(`no se pudo subir el PDF a ${clave} (${r.status} ${await r.text()})`)
}

// Comentario en formato wiki (API v2): [^archivo.pdf] muestra el adjunto dentro del comentario.
async function comentar(clave: string, e: Entrada, nombre: string): Promise<void> {
    const f = new Date(e.fecha)
    const dos = (n: number) => String(n).padStart(2, '0')
    const fecha = `${dos(f.getDate())}/${dos(f.getMonth() + 1)}/${f.getFullYear()} ${dos(f.getHours())}:${dos(f.getMinutes())}`
    const lineas = [
        `*Evidencia de ejecución automatizada · ${e.id} · ${e.estado}*`,
        `Agente: ${e.agente}`,
        `Fecha de ejecución: ${fecha}`,
        typeof e.nota === 'number' ? `Nota del juez: ${e.nota}/5` : '',
        e.repeticiones ? `Repeticiones: ${e.repeticiones}` : '',
        e.juez ? `Resumen del juez: ${e.juez}` : '',
        e.estado !== 'PASADO' && e.errores?.length ? `Motivo: ${e.errores.slice(0, 3).join(' · ').slice(0, 900)}` : '',
        '',
        `[^${nombre}]`
    ].filter((l, i, todas) => l !== '' || (i > 0 && todas[i - 1] !== ''))
    const r = await fetch(`${JIRA_URL}/rest/api/2/issue/${clave}/comment`, {
        method: 'POST',
        headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: lineas.join('\n') })
    })
    if (!r.ok) throw new Error(`se subió el PDF a ${clave}, pero no se pudo comentar (${r.status} ${await r.text()})`)
}

// ---------- Recorrido ----------

let hechos = 0, saltados = 0, fallidos = 0, sinPdf = 0
for (const { e, clave, pdf, nombre } of pendientes) {
    const etiqueta = `${e.id} → ${clave}`
    if (!fs.existsSync(pdf)) {
        console.log(`  ⚠️  ${etiqueta}: no encuentro el PDF (${pdf})`)
        sinPdf++
        continue
    }
    if (!CONFIRMAR) {
        console.log(`  • ${etiqueta}: subiría «${nombre}» y comentaría`)
        continue
    }
    try {
        if ((await adjuntosActuales(clave)).includes(nombre)) {
            console.log(`  ⏭️  ${etiqueta}: ya tiene «${nombre}», no se repite`)
            saltados++
            continue
        }
        await subirPdf(clave, pdf, nombre)
        await comentar(clave, e, nombre)
        console.log(`  ✅ ${etiqueta}: PDF adjunto y comentario agregado`)
        hechos++
    } catch (error) {
        console.log(`  ❌ ${etiqueta}: ${(error as Error).message}`)
        fallidos++
    }
}

console.log('')
if (CONFIRMAR) console.log(`Resultado: ${hechos} adjuntados, ${saltados} ya estaban, ${sinPdf} sin PDF, ${fallidos} con error.`)
else console.log(`Revisa la lista. ${sinPdf ? `${sinPdf} sin PDF. ` : ''}Para hacerlo de verdad:  npm run jira:evidencia -- --confirmar`)
