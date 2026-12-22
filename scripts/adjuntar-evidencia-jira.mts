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
//                                                      lee en Jira qué adjuntos y qué estado tiene cada Sub Test,
//                                                      sin modificar nada)
//   npm run jira:evidencia -- --cambiar-estado FIN-C-24,FIN-C-30 --confirmar
//                                                   ← además pasa esos Sub Tests a PASADO (solo si su último
//                                                      resultado es PASADO). Con --cambiar-estado y sin --casos
//                                                      solo cambia estados: no sube evidencia nueva.
//
// Qué hace, por cada caso cuyo ÚLTIMO resultado es PASADO y viene de Jira:
//   1. Busca su PDF en la carpeta de resultados (RESULTADOS_DIR), la ruta
//      exacta que guarda historial.json.
//   2. Lo sube como adjunto al Sub Test de ese caso (GOOG-204, GOOG-249…).
//   3. Agrega un comentario con la fecha, la nota del juez y el enlace al PDF.
//
// Cambio de estado (solo con --cambiar-estado; el panel siempre lo pregunta antes):
//   Pasa el Sub Test a PASADO siguiendo el flujo de Jira: NO EJECUTADO, FALLIDO, BLOQUEO o
//   NO APLICA → EN PROCESO → PASADO (desde EN PROCESO, directo). Se hace DESPUÉS de subir la
//   evidencia; si la subida falla, el estado no se toca. Queda anotado en el comentario.
//
// Qué NO hace, nunca:
//   - No cambia el estado del Test Execution (GOOG-203/248/307…), ni pasa un Sub Test a
//     FALLIDO u otro estado: solo a PASADO, y solo si se pide.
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

const PREFIJOS: Record<string, string> = { sas: 'SAS-', finanzas: 'FIN-', nextgen: 'NG-', dui: 'DUI-', consumidor: 'DEF-', opiniones: 'OPI-', login: 'PORTAL-LOGIN-', google: 'PORTAL-GOOGLE-', recuperacion: 'PORTAL-RECUP-' }
// Módulos del portal (test/Casos de prueba/casos-portal/casos-*.json) que traigan su prefijo.
try {
    const carpeta = path.resolve('test/Casos de prueba/casos-portal')
    for (const f of fs.readdirSync(carpeta).filter(f => /^casos-.+\.json$/.test(f))) {
        const m = JSON.parse(fs.readFileSync(path.join(carpeta, f), 'utf8'))
        if (m?.clave && m?.prefijo && !PREFIJOS[m.clave]) PREFIJOS[m.clave] = `${String(m.prefijo).toUpperCase()}-`
    }
} catch { /* sin módulos del portal */ }
// Agentes agregados desde el panel («Agregar agente»): su prefijo está en agentes-extra.json.
try {
    for (const a of JSON.parse(fs.readFileSync(path.resolve('agentes-extra.json'), 'utf8')) as any[])
        if (a?.clave && a?.prefijo && !PREFIJOS[a.clave]) PREFIJOS[a.clave] = `${String(a.prefijo).toUpperCase()}-`
} catch { /* sin agentes extra */ }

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
// Casos cuyo Sub Test se pasa a PASADO (el panel los manda solo si el usuario dijo que sí).
const CAMBIAR = argumento('cambiar-estado')?.toUpperCase().split(',').map(c => c.trim()).filter(Boolean)
// Casos a los que se sube evidencia: --casos; si solo vino --cambiar-estado, ninguno; si no vino nada, todos.
const SUBIR: string[] | null = CASOS ?? (CAMBIAR ? [] : null)
const ESTADO_DESTINO = 'PASADO'
// Qué últimos resultados se pueden subir: por defecto solo PASADO; el panel también ofrece CON ERROR
// (y el usuario elige cuáles).
const ESTADOS: string[] = (argumento('estados') ?? 'PASADO').toUpperCase().split(',').map(e => e.trim()).filter(e => e === 'PASADO' || e === 'CON ERROR')

interface Entrada {
    fecha: string, id: string, titulo: string, agente: string, refSuite?: string,
    estado: string, archivo: string, nota?: number, repeticiones?: string, juez?: string, errores?: string[],
    // Corrección de QA del panel («Corregir resultado»): el resultado que vale es el de QA.
    revisionQA?: { estadoJuez: string, resultado: string, motivo?: string, causa?: string, por?: string, fecha?: string, archivo?: string, jira?: any }
}

// ---------- Qué casos ----------

const historialRuta = path.join(CARPETA, 'historial.json')
if (!fs.existsSync(historialRuta)) {
    console.log(`❌ No encuentro ${historialRuta}. Revisa RESULTADOS_DIR en .env.local.`)
    process.exit(1)
}
if (AGENTE && !PREFIJOS[AGENTE]) {
    console.log(`❌ Agente desconocido: ${AGENTE}. Usa ${Object.keys(PREFIJOS).join(', ')}.`)
    process.exit(1)
}

// Desde el 18 dic 2026 la «Revisión de QA» del panel vale también para Jira: si QA corrigió el resultado
// del juez, aquí el caso va con el resultado de QA y, como evidencia, el PDF de la revisión (que conserva
// la conversación y las capturas de la ejecución). El comentario de Jira lleva el motivo de QA.
// Si «Corregir resultado» ya subió ese PDF, aparece como «Ya está en Jira».
const historial: Entrada[] = (JSON.parse(fs.readFileSync(historialRuta, 'utf8')) as Entrada[])
    .map((e) => e.revisionQA?.archivo ? { ...e, archivoJuez: e.archivo, archivo: e.revisionQA.archivo } : e)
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
    .filter((e) => (!CASOS && !CAMBIAR) || (CASOS ?? []).includes(e.id) || (CAMBIAR ?? []).includes(e.id))
    .filter((e) => !SOLO_ESTRES || /-EST-/.test(e.id))
    .sort((a, b) => a.id.localeCompare(b.id, 'es', { numeric: true }))
    .map((e) => {
        const clave = e.refSuite!.match(/^Jira (GOOG-\d+)/)![1]
        const pdf = path.join(CARPETA, ...`${e.archivo}.pdf`.split('/'))
        return { e, clave, pdf, nombre: path.basename(pdf) }
    })

if (CASOS || CAMBIAR) {
    const faltan = [...new Set([...(CASOS ?? []), ...(CAMBIAR ?? [])])].filter(c => !pendientes.some(p => p.e.id === c))
    if (faltan.length) console.log(`⚠️  Sin evidencia ${ESTADOS.join(' o ')} de Jira (no se suben): ${faltan.join(', ')}`)
}
console.log(`\n📋 Casos de Jira cuyo último resultado es ${ESTADOS.join(' o ')}: ${pendientes.length}${AGENTE ? ` (${AGENTE})` : ''}${CASO ? ` (${CASO})` : ''}${SOLO_ESTRES ? ' (pruebas de estrés)' : ''}`)
if (!pendientes.length && !JSON_SALIDA) process.exit(0)
console.log(CONFIRMAR
    ? `🚀 Modo real: ${SUBIR === null || SUBIR.length ? 'se subirá el PDF y se agregará un comentario en cada Sub Test' : 'no se sube evidencia nueva'}. ${CAMBIAR?.length ? `Se pasarán a ${ESTADO_DESTINO}: ${CAMBIAR.join(', ')}.` : 'No se cambia ningún estado.'}\n`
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
        let estado = fs.existsSync(pdf) ? 'listo' : 'sin-pdf', detalle = '', estadoJira = ''
        if (JIRA_EMAIL && JIRA_API_TOKEN) {
            try {
                const sub = await leerSubTest(clave)
                estadoJira = sub.estado
                if (estado === 'listo' && sub.adjuntos.includes(nombre)) estado = 'ya-subido'
            } catch (error) { detalle = (error as Error).message }
        }
        // Se puede proponer PASADO si el último resultado es PASADO, hay PDF de evidencia y el Sub Test no está ya en PASADO.
        const cambiable = e.estado === 'PASADO' && estado !== 'sin-pdf' && !!estadoJira && normal(estadoJira) !== ESTADO_DESTINO
        filas.push({ id: e.id, titulo: e.titulo, agente: e.agente, resultado: e.estado,
            revisionQA: e.revisionQA ? { estadoJuez: e.revisionQA.estadoJuez, por: e.revisionQA.por ?? '', motivo: e.revisionQA.motivo ?? '' } : null, jira: clave, fecha: e.fecha, nota: e.nota ?? null, repeticiones: e.repeticiones ?? '', motivo: e.estado !== 'PASADO' ? (e.errores?.[0] ?? '') : '', pdf: nombre, archivo: `${e.archivo}.pdf`, estado, detalle, estadoJira, estadoPropuesto: cambiable ? ESTADO_DESTINO : null })
    }
    fs.writeFileSync(path.resolve(JSON_SALIDA), JSON.stringify({ generado: new Date().toISOString(), filas }, null, 2))
    console.log(`💾 Vista previa: ${filas.length} caso/s · ${filas.filter(f => f.estado === 'listo').length} listos para subir · ${filas.filter(f => f.estado === 'ya-subido').length} ya en Jira · ${filas.filter(f => f.estado === 'sin-pdf').length} sin PDF · ${filas.filter(f => f.estadoPropuesto).length} se pueden pasar a ${ESTADO_DESTINO}`)
    process.exit(0)
}

// Estado y adjuntos del Sub Test (solo lectura).
async function leerSubTest(clave: string): Promise<{ estado: string, adjuntos: string[] }> {
    const r = await fetch(`${JIRA_URL}/rest/api/3/issue/${clave}?fields=attachment,status`, {
        headers: { Authorization: auth, Accept: 'application/json' }
    })
    if (!r.ok) throw new Error(`no pude leer ${clave} (${r.status} ${r.statusText})`)
    const datos: any = await r.json()
    return { estado: String(datos.fields?.status?.name ?? ''), adjuntos: (datos.fields?.attachment ?? []).map((a: any) => a.filename) }
}

// «En proceso» = «EN PROCESO»: sin tildes ni mayúsculas para comparar estados.
function normal(texto: string): string { return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim() }

// Lleva el Sub Test a «destino» siguiendo el flujo de Jira: usa la transición directa si
// existe; si no, pasa primero por EN PROCESO (flujo GOOG: NO EJECUTADO / FALLIDO / BLOQUEO /
// NO APLICA → EN PROCESO → PASADO). Devuelve el camino recorrido, por ejemplo
// ['NO EJECUTADO', 'EN PROCESO', 'PASADO'].
async function pasarA(clave: string, destino: string): Promise<string[]> {
    const camino = [(await leerSubTest(clave)).estado]
    for (let paso = 0; paso < 4; paso++) {
        const actual = camino[camino.length - 1]
        if (normal(actual) === normal(destino)) return camino
        const r = await fetch(`${JIRA_URL}/rest/api/3/issue/${clave}/transitions`, { headers: { Authorization: auth, Accept: 'application/json' } })
        if (!r.ok) throw new Error(`no pude leer las transiciones de ${clave} (${r.status} ${r.statusText})`)
        const transiciones: any[] = ((await r.json()) as any).transitions ?? []
        const hacia = (t: any) => String(t.to?.name ?? t.name ?? '')
        const elegida = transiciones.find(t => normal(hacia(t)) === normal(destino))
            ?? transiciones.find(t => normal(hacia(t)) === 'EN PROCESO' && normal(actual) !== 'EN PROCESO')
        if (!elegida) throw new Error(`desde «${actual}» Jira no ofrece pasar a ${destino} ni a EN PROCESO (opciones: ${transiciones.map(hacia).join(', ') || 'ninguna'})`)
        const p = await fetch(`${JIRA_URL}/rest/api/3/issue/${clave}/transitions`, {
            method: 'POST',
            headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({ transition: { id: elegida.id } })
        })
        if (!p.ok) throw new Error(`Jira no permitió pasar ${clave} de «${actual}» a «${hacia(elegida)}» (${p.status} ${await p.text()})`)
        camino.push(hacia(elegida))
    }
    throw new Error(`no se llegó a ${destino} después de 4 pasos (camino: ${camino.join(' → ')})`)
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
async function comentar(clave: string, e: Entrada, nombre: string, lineaEstado = '', titulo = 'Evidencia de ejecución automatizada'): Promise<void> {
    const f = new Date(e.fecha)
    const dos = (n: number) => String(n).padStart(2, '0')
    const fecha = `${dos(f.getDate())}/${dos(f.getMonth() + 1)}/${f.getFullYear()} ${dos(f.getHours())}:${dos(f.getMinutes())}`
    const lineas = [
        `*${titulo} · ${e.id} · ${e.estado}*`,
        `Agente: ${e.agente}`,
        `Fecha de ejecución: ${fecha}`,
        // Con visto bueno de QA (corrección del panel) no van datos del juez: solo el resultado de QA y su motivo.
        typeof e.nota === 'number' && !e.revisionQA ? `Nota del juez: ${e.nota}/5` : '',
        e.revisionQA ? `Resultado validado por QA: ${e.estado}` : '',
        e.revisionQA?.motivo ? `*Motivo de QA:* ${e.revisionQA.motivo}` : '',
        e.revisionQA?.por ? `Revisado por: ${e.revisionQA.por}` : '',
        e.repeticiones && !e.revisionQA ? `Repeticiones: ${e.repeticiones}` : '',
        e.juez && !e.revisionQA ? `Resumen del juez: ${e.juez}` : '',
        e.estado !== 'PASADO' && !e.revisionQA && e.errores?.length ? `Motivo: ${e.errores.slice(0, 3).join(' · ').slice(0, 900)}` : '',
        lineaEstado,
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

// Una corrección de QA que se sube a Jira desde aquí queda marcada en historial.json (revisionQA.jira):
// así el panel ya no ofrece «Deshacer» (solo se deshace antes de subirla a Jira).
function marcarCorreccionEnJira(e: Entrada, clave: string, adjunto: string, camino: string[]) {
    try {
        const todos: any[] = JSON.parse(fs.readFileSync(historialRuta, 'utf8'))
        const h = todos.find((x) => x.id === e.id && x.fecha === e.fecha)
        if (!h?.revisionQA) return
        h.revisionQA.jira = { subtest: clave, camino, adjunto, comentario: true, error: '', fecha: new Date().toISOString(), via: 'evidencia' }
        fs.writeFileSync(historialRuta, JSON.stringify(todos, null, 2))
    } catch (error) { console.log(`  ⚠️  ${e.id}: no se pudo anotar en el historial que la corrección de QA ya está en Jira (${(error as Error).message})`) }
}

// ---------- Recorrido ----------

let hechos = 0, saltados = 0, fallidos = 0, sinPdf = 0, cambiados = 0, sinCambio = 0
for (const { e, clave, pdf, nombre } of pendientes) {
    const etiqueta = `${e.id} → ${clave}`
    const subir = SUBIR === null || SUBIR.includes(e.id)
    const cambiar = !!CAMBIAR?.includes(e.id)
    if (cambiar && e.estado !== 'PASADO') { console.log(`  ⏭️  ${etiqueta}: su último resultado es ${e.estado}; el estado solo se pasa a ${ESTADO_DESTINO} si pasó`); sinCambio++ }
    const pasar = cambiar && e.estado === 'PASADO'
    if (!fs.existsSync(pdf)) {
        console.log(`  ⚠️  ${etiqueta}: no encuentro el PDF (${pdf})${pasar ? ' · el estado no se cambia sin evidencia' : ''}`)
        sinPdf++
        continue
    }
    if (!CONFIRMAR) {
        console.log(`  • ${etiqueta}: ${[subir ? `subiría «${nombre}» y comentaría` : '', pasar ? `pasaría el Sub Test a ${ESTADO_DESTINO}` : ''].filter(Boolean).join(' y ') || 'nada'}`)
        continue
    }
    try {
        const yaEsta = (await leerSubTest(clave)).adjuntos.includes(nombre)
        let subio = false
        if (subir && !yaEsta) { await subirPdf(clave, pdf, nombre); subio = true }
        else if (subir) { console.log(`  ⏭️  ${etiqueta}: ya tiene «${nombre}», no se repite`); saltados++ }
        // El estado se cambia después de subir la evidencia (si la subida falló, no se llega aquí).
        let lineaEstado = ''
        let caminoQA: string[] = []
        if (pasar) {
            try {
                const camino = await pasarA(clave, ESTADO_DESTINO)
                caminoQA = camino
                lineaEstado = camino.length > 1 ? `Estado del Sub Test: ${camino.join(' → ')} (cambio confirmado por quien ejecutó)` : `Estado del Sub Test: ya estaba en ${ESTADO_DESTINO}`
                if (camino.length > 1) cambiados++; else sinCambio++
                console.log(`  🔁 ${etiqueta}: ${camino.join(' → ')}`)
            } catch (error) {
                lineaEstado = `No se pudo cambiar el estado del Sub Test a ${ESTADO_DESTINO}: ${(error as Error).message}`.slice(0, 600)
                console.log(`  ❌ ${etiqueta}: ${lineaEstado}`)
                fallidos++
            }
        }
        if (subio) {
            await comentar(clave, e, nombre, lineaEstado)
            console.log(`  ✅ ${etiqueta}: PDF adjunto y comentario agregado`)
            hechos++
            if (e.revisionQA) marcarCorreccionEnJira(e, clave, nombre, caminoQA)
        } else if (pasar && lineaEstado) {
            // Sin evidencia nueva: un comentario corto deja constancia del cambio de estado y de su evidencia.
            await comentar(clave, e, nombre, lineaEstado, 'Cambio de estado por ejecución automatizada')
            if (e.revisionQA) marcarCorreccionEnJira(e, clave, nombre, caminoQA)
        }
    } catch (error) {
        console.log(`  ❌ ${etiqueta}: ${(error as Error).message}${pasar ? ' · el estado no se cambió' : ''}`)
        fallidos++
    }
}

console.log('')
if (CONFIRMAR) console.log(`Resultado: ${hechos} adjuntados, ${saltados} ya estaban, ${sinPdf} sin PDF, ${cambiados} pasados a ${ESTADO_DESTINO}, ${fallidos} con error.`)
else console.log(`Revisa la lista. ${sinPdf ? `${sinPdf} sin PDF. ` : ''}Para hacerlo de verdad:  npm run jira:evidencia -- --confirmar`)
