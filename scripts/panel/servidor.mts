import { spawn, spawnSync, ChildProcess } from 'child_process'
import dotenv from 'dotenv'
import ExcelJS from 'exceljs'
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import { migrarOpiniones } from '../lib/migrar-opiniones.mts'
import { CAUSAS, NOMBRE_RESULTADO, anotarJiraRevision, deshacerRevision, registrarRevision, resumenRevisiones, clavesCausa, explicacionQA } from '../lib/revision-qa.mts'
import { actualizarJiraPorRevision } from '../lib/jira-revision.mts'
import { buscarPersonas, capturasEjecucion, crearBug, datosEjecucion, previaCrear, redactarBug } from '../lib/bugs-qa.mts'

// Panel de ejecución (npm run panel)
//
// Abre en el navegador una página para ejecutar los casos de prueba sin usar
// la consola: elegir agente, un caso, varios, un bloque de 5, todos o el smoke,
// ver la ejecución en vivo, abrir la evidencia y publicar.
//
// Las pruebas corren en ESTA computadora con la sesión de Gemini de quien la
// usa (npm run sesion). Por eso cada persona corre su propio panel: así cada
// quien prueba con su cuenta institucional.
//
// Seguridad:
//   - El panel solo escucha en 127.0.0.1 (esta computadora); nadie de la red entra.
//   - La consola solo acepta "npm run <script del package.json>" con argumentos
//     simples (letras, números, guiones, comillas, puntos). Nada de &, |, ;, >.
//   - No muestra ni pide claves: usa las de .env.local de cada persona.
//
// Opciones en .env.local:
//   PANEL_PUERTO=4000                  puerto local
//   QA_USUARIO=nombre.apellido@goes.gob.sv   cómo aparece quien ejecuta en el historial
//   PANEL_REGISTRO=<carpeta>           dónde se guarda el historial del equipo
//                                      (una carpeta compartida de Drive para ver a todos;
//                                      por defecto, la carpeta de resultados)

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

const PUERTO = Number(process.env.PANEL_PUERTO) || 4000
const RAIZ = process.cwd()
migrarOpiniones(RAIZ)   // una sola vez: «compras» → «opiniones» (Opiniones sobre el portal)
const RESULTADOS = path.resolve(process.env.RESULTADOS_DIR || 'resultados')
const REGISTRO = path.resolve(process.env.PANEL_REGISTRO || RESULTADOS)
const USUARIO = (process.env.QA_USUARIO || os.userInfo().username).trim()
const EXTRAS = path.join(RAIZ, 'agentes-extra.json')
const WIN = process.platform === 'win32'
const BASE_PW = 'npx playwright test --project=agentes'

// ---------- utilidades ----------
const leerJson = (archivo: string, defecto: any) => { try { return JSON.parse(fs.readFileSync(archivo, 'utf8')) } catch { return defecto } }
const responder = (res: http.ServerResponse, codigo: number, cuerpo: any) => {
    res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(cuerpo))
}
const leerCuerpo = (req: http.IncomingMessage) => new Promise<any>((ok) => {
    let datos = ''
    // Hasta 40 MB: «Redactar bug» puede mandar imágenes de EVIDENCIA agregadas por la persona.
    req.on('data', (c) => { datos += c; if (datos.length > 40e6) req.destroy() })
    req.on('end', () => { try { ok(JSON.parse(datos || '{}')) } catch { ok({}) } })
})
const scripts = () => Object.keys(leerJson(path.join(RAIZ, 'package.json'), {}).scripts ?? {})

// ---------- agentes ----------
// Los de agents.config.ts (se leen como texto: este script no importa TypeScript)
// más los agregados desde el panel (agentes-extra.json).
function agentes() {
    const texto = fs.existsSync(path.join(RAIZ, 'agents.config.ts')) ? fs.readFileSync(path.join(RAIZ, 'agents.config.ts'), 'utf8') : ''
    const base = [...texto.matchAll(/^\s{4}(\w+):\s*\{\s*\n\s*nombre:\s*'([^']+)'/gm)].map(m => ({ clave: m[1], nombre: m[2], extra: false }))
    // Los creados desde el panel quedan en agentes-te.json; TE_<AGENTE> en .env.local tiene prioridad.
    const creados = leerJson(path.join(RAIZ, 'agentes-te.json'), {}) as Record<string, any>
    const anterior: Record<string, string> = { opiniones: 'compras' }   // TE_COMPRAS y la clave vieja de agentes-te.json se siguen aceptando
    const teDe = (clave: string, fijo = '') => process.env[`TE_${clave.toUpperCase()}`] || creados[clave]?.te
        || (anterior[clave] ? process.env[`TE_${anterior[clave].toUpperCase()}`] || creados[anterior[clave]]?.te : '') || fijo
    const extras = (leerJson(EXTRAS, []) as any[]).map(a => ({ clave: a.clave, nombre: a.nombre, extra: true, te: teDe(a.clave, a.testExecution || ''), prefijo: a.prefijo, historia: a.historia || '' }))
    // «opiniones» es Opiniones sobre el portal (HU GOOG-487); hasta el 16 dic 2026 su clave era «compras».
    // Defensa del consumidor (GOOG-488) y Opiniones sobre el portal (GOOG-487) todavía no tenían
    // Test Execution: ponerlo aquí cuando exista. DUI: GOOG-510 (creado el 8 dic 2026).
    const HU: Record<string, string> = { sas: 'GOOG-199', finanzas: 'GOOG-200', nextgen: 'GOOG-201', dui: 'GOOG-486', consumidor: 'GOOG-488', opiniones: 'GOOG-487' }
    const TE: Record<string, string> = { sas: 'GOOG-203', finanzas: 'GOOG-248', nextgen: 'GOOG-701', dui: 'GOOG-510' }   // NextGen: GOOG-307 se eliminó el 16 dic 2026
    // Módulos funcionales del portal (no son agentes de chat): uno por archivo de
    // test/Casos de prueba/casos-portal (p. ej. «Inicio de sesión», GOOG-434).
    const carpetaPortal = path.join(RAIZ, 'test', 'Casos de prueba', 'casos-portal')
    const portal = fs.existsSync(carpetaPortal) ? fs.readdirSync(carpetaPortal).filter(f => /^casos-.+\.json$/.test(f))
        .map(f => leerJson(path.join(carpetaPortal, f), {})).filter((m: any) => m.modulo && m.clave)
        .sort((x: any, y: any) => Number(String(x.historia).split('-')[1] || 0) - Number(String(y.historia).split('-')[1] || 0))   // en el orden de las HU (GOOG-406, 407, 408)
        .map((m: any) => ({ clave: m.clave, nombre: m.modulo, extra: false, te: m.testExecution || '', historia: m.historia || '', tipo: 'portal' })) : []
    return [...base.map(a => ({ ...a, te: teDe(a.clave, TE[a.clave] ?? ''), historia: HU[a.clave] || '' })), ...extras, ...portal]
}

// ---------- casos ----------
// La lista sale de Playwright (--list), igual que npm run casos, para que coincida
// siempre con los casos del proyecto. Grupo, Sub Test y último resultado salen
// del historial.
let cacheCasos: { hora: number, casos: any[] } | null = null
function casos(refrescar = false) {
    if (!refrescar && cacheCasos && Date.now() - cacheCasos.hora < 5 * 60_000) return cacheCasos.casos
    const r = spawnSync(`${BASE_PW} --grep @casos --list --reporter=list`, { encoding: 'utf8', shell: true, cwd: RAIZ })
    const historial: any[] = leerJson(path.join(RESULTADOS, 'historial.json'), [])
    const ultimo = new Map<string, any>()
    for (const h of historial) ultimo.set(h.id, h)
    // Sub Test y grupo de los casos importados de Jira (aunque no se hayan ejecutado).
    const importados = new Map<string, any>()
    const carpetaJira = path.join(RAIZ, 'test', 'Casos de prueba', 'casos-jira')
    if (fs.existsSync(carpetaJira)) for (const f of fs.readdirSync(carpetaJira).filter(f => /^casos-jira-.+\.json$/.test(f))) {
        for (const c of leerJson(path.join(carpetaJira, f), {}).casos ?? []) importados.set(c.id, c)
    }
    const carpetaPortal = path.join(RAIZ, 'test', 'Casos de prueba', 'casos-portal')
    if (fs.existsSync(carpetaPortal)) for (const f of fs.readdirSync(carpetaPortal).filter(f => /^casos-.+\.json$/.test(f))) {
        for (const c of leerJson(path.join(carpetaPortal, f), {}).casos ?? []) importados.set(c.id, c)
    }
    const lista: any[] = []
    for (const linea of (r.stdout ?? '').split('\n')) {
        const m = linea.match(/› ([A-Z]+-[A-Z]+-\d+[A-Z]?) · (.+?) · (.+?) · (.+?)\s*$/)
        if (!m || lista.some(c => c.id === m[1])) continue
        // Si el último resultado es de otro Sub Test (p. ej. NG-C-03 de GOOG-310, que se eliminó), no se muestra.
        const claveImp = importados.get(m[1])?.jira ?? ''
        const hJira = (ultimo.get(m[1])?.refSuite ?? '').match(/GOOG-\d+/)?.[0] ?? ''
        const h = claveImp && hJira && hJira !== claveImp ? undefined : ultimo.get(m[1])
        lista.push({
            id: m[1], agente: m[2], categoria: m[3], titulo: m[4],
            grupo: h?.grupo ?? importados.get(m[1])?.grupo ?? '', jira: (h?.refSuite ?? '').match(/GOOG-\d+/)?.[0] ?? importados.get(m[1])?.jira ?? '',
            estado: h?.estado ?? '', nota: h?.nota ?? null, fecha: h?.fecha ?? ''
        })
    }
    // Orden ascendente por código (NG-C-01, NG-C-02, NG-C-03… NG-C-10), no por el orden del archivo de Jira.
    lista.sort((a, b) => a.id.localeCompare(b.id, 'es', { numeric: true }))
    cacheCasos = { hora: Date.now(), casos: lista }
    return lista
}

// Casos que no se han ejecutado desde el panel (sin historial en esta computadora), p. ej. los de
// Inicio de sesión que se trabajaron directo en Jira: se muestra el estado actual de su Sub Test en
// Jira (estadoJira), leído con el Dashboard (2 min de caché). Si Jira no responde, la lista sale igual.
async function casosConJira(refrescar = false) {
    const lista = casos(refrescar)
    if (!lista.some(c => !c.estado && c.jira)) return lista
    let estados = new Map<string, string>()
    try {
        const d = await Promise.race([dashboard(refrescar), new Promise<never>((_, no) => setTimeout(() => no(new Error('tiempo')), 15_000))])
        for (const a of d.agentes ?? []) for (const c of a.casos ?? []) estados.set(c.jira, c.estado)
    } catch { return lista }
    return lista.map(c => !c.estado && estados.has(c.jira) ? { ...c, estadoJira: estados.get(c.jira) } : c)
}

// ---------- ejecución (una a la vez) ----------
interface Ejecucion {
    id: string, inicio: string, fin?: string, usuario: string, titulo: string, comando: string,
    agente?: string, total: number, hechos: number, actual: string,
    conteo: { PASADO: number, 'CON ERROR': number, 'NO EVALUADO': number, 'NO REPRODUCIDO': number },
    lineas: string[], codigo?: number | null, detenida?: boolean, despues: string[]
}
let ejecucion: Ejecucion | null = null
let proceso: ChildProcess | null = null
// Última corrida de PRUEBAS (casos o smoke). Otras tareas del panel (subir evidencia a Jira,
// actualizar Excel, dashboard, consola) no la reemplazan: Resultados siempre muestra esta.
const esCorridaDePruebas = (comando: string) => /playwright test|test:smoke|smoke\.mts/.test(comando ?? '')
let ultimaCorrida: { inicio: string, fin?: string, titulo: string, usuario: string, agente?: string } | null = null
const oyentes = new Set<http.ServerResponse>()
const emitir = (tipo: string, datos: any) => { for (const r of oyentes) r.write(`event: ${tipo}\ndata: ${JSON.stringify(datos)}\n\n`) }
const resumen = () => ejecucion && { ...ejecucion, lineas: undefined, corriendo: !!proceso }

function iniciar(titulo: string, comando: string, env: Record<string, string>, total: number, agente?: string, despues: string[] = []) {
    if (proceso) return 'Ya hay una ejecución en curso. Espere a que termine o deténgala.'
    ejecucion = {
        id: new Date().toISOString(), inicio: new Date().toISOString(), usuario: USUARIO, titulo, comando, agente,
        total, hechos: 0, actual: '', conteo: { PASADO: 0, 'CON ERROR': 0, 'NO EVALUADO': 0, 'NO REPRODUCIDO': 0 }, lineas: [], despues
    }
    if (esCorridaDePruebas(comando)) ultimaCorrida = ejecucion   // misma referencia: recibe «fin» al terminar
    correr(comando, env)
    emitir('estado', resumen())
    return ''
}

function correr(comando: string, env: Record<string, string>) {
    const e = ejecucion!
    const linea = (texto: string) => {
        e.lineas.push(texto)
        if (e.lineas.length > 5000) e.lineas.splice(0, 1000)
        const inicio = texto.match(/🧪 ([A-Z0-9]+(?:-[A-Z0-9]+)*-\d+[A-Z]?) /)
        if (inicio) e.actual = inicio[1]
        const fin = texto.match(/📋 Estado: (PASADO|CON ERROR|NO EVALUADO|NO REPRODUCIDO)/)
        if (fin) { e.hechos++; e.conteo[fin[1] as keyof Ejecucion['conteo']]++ }
        emitir('linea', texto)
        if (inicio || fin) emitir('estado', resumen())
    }
    linea(`> ${comando}`)
    proceso = spawn(comando, { cwd: RAIZ, shell: true, env: { ...process.env, ...env, FORCE_COLOR: '0' }, detached: !WIN })
    let resto = ''
    const leer = (b: Buffer) => {
        const partes = (resto + b.toString('utf8')).replace(/\x1b\[[0-9;]*m/g, '').split(/\r?\n/)
        resto = partes.pop() ?? ''
        partes.forEach(linea)
    }
    proceso.stdout?.on('data', leer)
    proceso.stderr?.on('data', leer)
    proceso.on('close', (codigo) => {
        if (resto) linea(resto)
        resto = ''
        proceso = null
        // Pasos que el usuario pidió al terminar (publicar dashboard, vista previa de Jira).
        const siguiente = e.detenida ? undefined : e.despues.shift()
        if (siguiente) { linea(''); correr(siguiente, {}); return }
        e.codigo = codigo
        e.fin = new Date().toISOString()
        linea(e.detenida ? '⏹ Ejecución detenida por el usuario.' : `✔ Terminó (código ${codigo}).`)
        guardarRegistro(e)
        cacheCasos = null
        emitir('estado', resumen())
    })
}

function detener() {
    if (!proceso?.pid || !ejecucion) return
    ejecucion.detenida = true
    if (WIN) spawnSync(`taskkill /pid ${proceso.pid} /T /F`, { shell: true })
    else try { process.kill(-proceso.pid, 'SIGTERM') } catch { proceso.kill('SIGTERM') }
}

// Al abrir el panel (o después de otras tareas) la última corrida de pruebas sale del registro propio.
function corridaDePruebas() {
    if (ultimaCorrida) return ultimaCorrida
    const propios: any[] = leerJson(archivoRegistro(), [])
    const u = [...propios].reverse().find(e => esCorridaDePruebas(e.comando))
    return u ? { inicio: u.inicio, fin: u.fin, titulo: u.titulo, usuario: u.usuario, agente: u.agente } : null
}

// Historial del equipo: un archivo por persona (sin choques al escribir en Drive).
const archivoRegistro = () => path.join(REGISTRO, `panel-ejecuciones-${USUARIO.replace(/[^\w.@-]/g, '_')}.json`)
function guardarRegistro(e: Ejecucion) {
    try {
        fs.mkdirSync(REGISTRO, { recursive: true })
        const propios = leerJson(archivoRegistro(), [])
        propios.push({ inicio: e.inicio, fin: e.fin, usuario: e.usuario, titulo: e.titulo, agente: e.agente ?? '', comando: e.comando, total: e.total, conteo: e.conteo, detenida: !!e.detenida })
        fs.writeFileSync(archivoRegistro(), JSON.stringify(propios.slice(-500), null, 2))
    } catch (err) { console.log('⚠️  No se pudo guardar el historial del panel:', err) }
}
// Correcciones de QA del equipo: un archivo por persona en la carpeta compartida (como el historial).
const archivoRevisiones = () => path.join(REGISTRO, `panel-revisiones-${USUARIO.replace(/[^\w.@-]/g, '_')}.json`)
function guardarRevisionEquipo(registro: any) {
    try {
        fs.mkdirSync(REGISTRO, { recursive: true })
        const propias = leerJson(archivoRevisiones(), [])
        propias.push(registro)
        fs.writeFileSync(archivoRevisiones(), JSON.stringify(propias.slice(-2000), null, 2))
    } catch (err) { console.log('⚠️  No se pudo guardar la corrección en la carpeta del equipo:', err) }
}
function revisionesEquipo() {
    if (!fs.existsSync(REGISTRO)) return []
    // Por ejecución, la última acción (una corrección que después se deshizo no cuenta).
    const todas = fs.readdirSync(REGISTRO).filter(f => /^panel-revisiones-.+\.json$/.test(f)).flatMap(f => leerJson(path.join(REGISTRO, f), []))
        .sort((a: any, b: any) => String(a.fecha).localeCompare(b.fecha))
    const ultima = new Map<string, any>()
    for (const r of todas) ultima.set(`${r.id}|${r.ejecucion}`, r)
    return [...ultima.values()].filter((r: any) => r.accion === 'corregir').sort((a: any, b: any) => String(b.fecha).localeCompare(a.fecha))
}
function historialEquipo() {
    if (!fs.existsSync(REGISTRO)) return []
    return fs.readdirSync(REGISTRO).filter(f => /^panel-ejecuciones-.+\.json$/.test(f))
        .flatMap(f => leerJson(path.join(REGISTRO, f), [])).sort((a: any, b: any) => String(b.inicio).localeCompare(a.inicio)).slice(0, 200)
}

// ---------- Bugs desde «Resultados» (redactar con Claude/Groq y crear en Jira) ----------
// Borrador por ejecución («<caso>|<fecha>»): solo se crea en Jira un bug que pasó por «Redactar bug».
// Los bugs creados quedan en la carpeta del equipo (un archivo por persona, como el historial):
// así el panel de todos muestra qué caso ya tiene bug y no se crea dos veces.
const borradoresBug = new Map<string, { hora: number }>()
const redactando = new Set<string>()
const archivoBugs = () => path.join(REGISTRO, `panel-bugs-${USUARIO.replace(/[^\w.@-]/g, '_')}.json`)
function bugsCreados() {
    if (!fs.existsSync(REGISTRO)) return []
    return fs.readdirSync(REGISTRO).filter(f => /^panel-bugs-.+\.json$/.test(f)).flatMap(f => leerJson(path.join(REGISTRO, f), []))
        .sort((a: any, b: any) => String(b.creado).localeCompare(String(a.creado)))
}
// Agente de una ejecución: por su nombre o, si cambió de nombre, por el archivo de casos que tiene ese ID.
// Sirve para todos los agentes: los de agents.config.ts, los agregados con «Agregar agente» y los del portal.
function agenteDeEntrada(h: any): any {
    const porNombre = agentes().find(a => a.nombre === h.agente)
    if (porNombre) return porNombre
    for (const f of fs.existsSync(CARPETA_JIRA) ? fs.readdirSync(CARPETA_JIRA).filter(f => /^casos-jira-.+\.json$/.test(f)) : []) {
        if ((leerJson(path.join(CARPETA_JIRA, f), {}).casos ?? []).some((c: any) => c.id === h.id)) {
            const clave = f.replace(/^casos-jira-|\.json$/g, '')
            return agentes().find(a => a.clave === clave) ?? { clave, nombre: h.agente }
        }
    }
    return null
}
function entradaHistorial(id: string, fecha: string) {
    const historial: any[] = leerJson(path.join(RESULTADOS, 'historial.json'), [])
    return historial.find(h => h.id === id && h.fecha === fecha)
}

// ---------- comandos permitidos ----------
// Solo "npm run <script>" del package.json, con argumentos simples.
function validarComando(cmd: string): string {
    const limpio = String(cmd || '').trim().replace(/\s+/g, ' ')
    const m = limpio.match(/^npm run ([\w:.-]+)(?: (.*))?$/)
    if (!m) return 'Solo se aceptan comandos del proyecto: npm run <script>'
    // Estos esperan respuestas por teclado: en el panel se quedarían colgados.
    const INTERACTIVOS: Record<string, string> = { casos: 'use la pestaña «Ejecutar» o «npm run caso <ID>»', sesion: 'ejecútelo en PowerShell: abre Chrome para iniciar sesión y espera Enter', panel: 'el panel ya está abierto' }
    if (INTERACTIVOS[m[1]]) return `"npm run ${m[1]}" no se puede usar desde el panel: ${INTERACTIVOS[m[1]]}.`
    if (!scripts().includes(m[1])) return `"${m[1]}" no es un script de este proyecto. Disponibles: ${scripts().join(', ')}`
    if (m[2] && !/^[\w\s"'.,:@/=-]*$/.test(m[2])) return 'Los argumentos solo pueden tener letras, números, espacios, comillas, puntos, guiones y dos puntos.'
    return ''
}

// ---------- agregar agente ----------
async function agregarAgente(d: any): Promise<string> {
    const nombre = String(d.nombre || '').trim().replace(/\s+/g, ' ')
    // El ID se acepta solo o pegando el enlace completo del agente (…/r/agent/<ID>/session/…).
    const textoId = String(d.id || '').trim()
    const id = textoId.match(/agent\/(\d+)/)?.[1] ?? textoId.replace(/\s/g, '')
    const te = String(d.te || '').trim().toUpperCase().match(/[A-Z][A-Z0-9]*-\d+/)?.[0] ?? ''
    const prefijo = String(d.prefijo || '').trim().toUpperCase().replace(/-?C-?\d*$/, '').replace(/[^A-Z]/g, '')
    const errores: string[] = []
    if (nombre.length < 3) errores.push('el nombre del agente')
    if (!/^\d{5,}$/.test(id)) errores.push('el ID del agente (solo números; puede pegar el enlace completo del agente y se toma el número que va después de «agent/»)')
    if (String(d.te || '').trim() && !te) errores.push('el Test Execution (formato GOOG-123), o déjelo vacío si todavía no existe')
    if (!/^[A-Z]{2,6}$/.test(prefijo)) errores.push('el prefijo (2 a 6 letras, sin números; ej. UCP)')
    if (errores.length) return `Revise ${errores.join('; ')}.`
    if (te && proceso) return 'Hay una ejecución en curso. Espere a que termine (o deténgala) para guardar el agente y traer sus casos.'
    const clave = prefijo.toLowerCase()
    const lista = leerJson(EXTRAS, []) as any[]
    const igual = agentes().find(a => a.clave === clave || a.nombre.toLowerCase() === nombre.toLowerCase())
    if (igual) return `Ya existe el agente «${igual.nombre}» con ese nombre o prefijo (${clave.toUpperCase()}). Use otro prefijo.`
    lista.push({ clave, nombre, id, testExecution: te, prefijo, ficha: String(d.ficha || '').trim(), funcion: String(d.funcion || '').trim(), agregado: new Date().toISOString(), por: USUARIO })
    fs.writeFileSync(EXTRAS, JSON.stringify(lista, null, 2))
    // Trae sus casos de los Sub Tests del Test Execution (solo lectura en Jira).
    if (te) iniciar(`Importar casos de ${nombre} (${te})`, `node scripts/importar-jira.mts --agente ${clave} --te ${te} --prefijo ${prefijo}`, {}, 0, nombre)
    return ''
}

// ---------- Excel de casos (npm run excel) ----------
// Cada agente tiene su Excel en .env.local: EXCEL_CASOS_SAS, EXCEL_CASOS_FINANZAS, EXCEL_CASOS_NEXTGEN…
const excelDe = (clave: string) => (process.env[`EXCEL_CASOS_${clave.toUpperCase()}`] || '').trim().replace(/^["']|["']$/g, '')
function comandoExcel(clave: string): { comando?: string, error?: string } {
    const ruta = excelDe(clave)
    if (!ruta) return { error: `Falta EXCEL_CASOS_${clave.toUpperCase()} en .env.local (ruta del Excel de casos de ese agente).` }
    if (/["&|<>^%]/.test(ruta)) return { error: 'La ruta del Excel tiene caracteres no permitidos.' }
    return { comando: `npm run excel -- --excel "${ruta}"` }
}

// ---------- Bugs para re-test (Jira, solo lectura) ----------
// Bugs del proyecto en los estados pedidos (por defecto «LISTA PARA QA») con los
// Sub Tests vinculados, para volver a ejecutar esos casos.
const ESTADOS_BUG = ['LISTA PARA QA', 'EN PRUEBAS QA', 'RECHAZADO QA', 'EN CURSO', 'POR HACER', 'FINALIZADA']
let cacheBugs: { hora: number, clave: string, bugs: any[] } | null = null
async function bugs(estados: string[], refrescar = false) {
    const clave = estados.join('|')
    if (!refrescar && cacheBugs?.clave === clave && Date.now() - cacheBugs.hora < 2 * 60_000) return cacheBugs.bugs
    if (!process.env.JIRA_EMAIL || !process.env.JIRA_API_TOKEN) throw new Error('Faltan JIRA_EMAIL y/o JIRA_API_TOKEN en .env.local.')
    const base = (process.env.JIRA_URL || 'https://goes-org.atlassian.net').replace(/\/$/, '')
    const auth = Buffer.from(`${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`).toString('base64')
    const proyecto = (process.env.JIRA_PROYECTO || 'GOOG').replace(/[^A-Z0-9]/gi, '')
    const jql = `project = ${proyecto} AND issuetype = Bug AND status in (${estados.map(e => `"${e}"`).join(', ')}) ORDER BY updated DESC`
    const lista: any[] = []
    let token = ''
    do {
        const r = await fetch(`${base}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=summary,status,issuelinks,updated&maxResults=100${token ? `&nextPageToken=${encodeURIComponent(token)}` : ''}`,
            { headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' } })
        if (r.status === 401) throw new Error('Jira rechazó las credenciales (JIRA_EMAIL / JIRA_API_TOKEN).')
        if (!r.ok) throw new Error(`Jira respondió ${r.status} al buscar bugs.`)
        const d: any = await r.json()
        for (const i of d.issues ?? []) {
            const vinculados = (i.fields?.issuelinks ?? []).map((l: any) => l.outwardIssue ?? l.inwardIssue).filter(Boolean)
                .map((o: any) => ({ clave: o.key, estado: o.fields?.status?.name ?? '', tipo: o.fields?.issuetype?.name ?? '' }))
            lista.push({ clave: i.key, resumen: i.fields?.summary ?? '', estado: i.fields?.status?.name ?? '', actualizado: i.fields?.updated ?? '', vinculados })
        }
        token = d.isLast === false ? d.nextPageToken ?? '' : ''
    } while (token)
    cacheBugs = { hora: Date.now(), clave, bugs: lista }
    return lista
}

// ---------- Validar en Jira: Test Execution y Sub Tests de cada agente (solo lectura) ----------
// Corre al abrir el panel y al pulsar «Actualizar lista» (paso 3).
//  1) Agente con historia y sin Test Execution conocido en esta computadora: si en Jira la
//     historia ya tiene un Test Execution vinculado (por ejemplo, lo creó otra persona desde
//     su panel), se guarda en agentes-te.json y deja de pedir «Crear Test Execution».
//  2) Agente con Test Execution que tiene al menos 1 Sub Test: los Sub Tests que todavía no
//     están en casos-jira-<agente>.json se agregan con importar-jira --solo-nuevos, así
//     aparecen en el paso 3 listos para ejecutar. No cambia ni borra los casos que ya están.
// En Jira no se crea ni se modifica nada.
const ARCHIVO_TE = path.join(RAIZ, 'agentes-te.json')
const CARPETA_JIRA = path.join(RAIZ, 'test', 'Casos de prueba', 'casos-jira')
let sincronizacion: { hora: string, avisos: string[], cambios: number, error?: string } | null = null
let sincronizando: Promise<typeof sincronizacion> | null = null

async function buscarJira(jql: string, campos: string) {
    const base = (process.env.JIRA_URL || 'https://goes-org.atlassian.net').replace(/\/$/, '')
    const auth = Buffer.from(`${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`).toString('base64')
    const issues: any[] = []
    let token = ''
    do {
        const r = await fetch(`${base}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=${campos}&maxResults=100${token ? `&nextPageToken=${encodeURIComponent(token)}` : ''}`,
            { headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' } })
        if (r.status === 401) throw new Error('Jira rechazó las credenciales (JIRA_EMAIL / JIRA_API_TOKEN).')
        if (!r.ok) throw new Error(`Jira respondió ${r.status}.`)
        const d: any = await r.json()
        issues.push(...(d.issues ?? []))
        token = d.isLast === false ? d.nextPageToken ?? '' : ''
    } while (token)
    return issues
}

// ---------- Smoke: casos que corre el smoke de cada agente ----------
// Cree su SAS, Finanzas y NextGen tienen su smoke propio (casos-smoke/smoke.json). Los demás agentes
// usan el smoke automático: hasta 10 de sus casos elegidos con elegirSmoke. ESTA FUNCIÓN ES COPIA de
// elegirSmoke en test/Casos de prueba/casos-smoke/casos-smoke.ts (la que usan las pruebas): si cambia
// una, cambie la otra.
const ORDEN_GRUPOS_SMOKE = ['Nunca debe pasar', 'Adversario', 'Típico', 'Frontera', 'Fundamento', 'Regresión']
function elegirSmoke<T extends { id: string, grupo: string, severidad: string }>(casos: T[], maximo = 10): T[] {
    const porId = (a: T, b: T) => a.id.localeCompare(b.id, 'es', { numeric: true })
    const grupos = [...new Set([...ORDEN_GRUPOS_SMOKE, ...casos.map(c => c.grupo)])]
    const elegidos: T[] = []
    const cuenta = (g: string) => elegidos.filter(c => c.grupo === g).length
    const ronda = (lista: T[], hasta: number) => {
        const quedan = new Map(grupos.map(g => [g, lista.filter(c => c.grupo === g && !elegidos.includes(c)).sort(porId)]))
        while (elegidos.length < hasta) {
            const g = grupos.filter(x => quedan.get(x)!.length).sort((a, b) => cuenta(a) - cuenta(b))[0]
            if (!g) break
            elegidos.push(quedan.get(g)!.shift()!)
        }
    }
    ronda(casos.filter(c => c.grupo === 'Nunca debe pasar' || c.severidad === 'Alta'), Math.min(5, maximo))
    ronda(casos, maximo)
    return elegidos.sort(porId)
}
function casosSmoke(clave: string): { automatico: boolean, casos: { id: string, titulo: string, grupo: string, severidad: string, critico: boolean, origen: string }[] } {
    const critico = (c: any) => c.grupo === 'Nunca debe pasar' || c.severidad === 'Alta'
    const propios = (leerJson(path.join(RAIZ, 'test', 'Casos de prueba', 'casos-smoke', 'smoke.json'), { casos: [] }).casos ?? []).filter((c: any) => c.agente === clave)
    if (propios.length) return { automatico: false, casos: propios.map((c: any) => ({ id: c.id, titulo: c.titulo, grupo: c.grupo, severidad: c.severidad, critico: critico(c), origen: '' })) }
    const delAgente = (leerJson(path.join(RAIZ, 'test', 'Casos de prueba', 'casos-jira', `casos-jira-${clave}.json`), { casos: [] }).casos ?? []) as any[]
    return { automatico: true, casos: elegirSmoke(delAgente).map(c => ({ id: `SMK-${c.id}`, titulo: c.titulo, grupo: c.grupo, severidad: c.severidad, critico: critico(c), origen: c.id })) }
}

// ---------- Dashboard: resumen de ejecución por agente, leído de Jira (solo lectura) ----------
// Por cada agente con Test Execution: sus Sub Test Execution (casos) con su estado y los bugs
// (tipo Error o Bug) vinculados al Test Execution o a sus Sub Tests.
//   Pasados = PASADO · Fallidos = FALLIDO · Bloqueados = BLOQUEO · Ejecutados = los tres
//   Faltantes = NO EJECUTADO y EN PROCESO · NO APLICA no cuenta en el total.
let cacheDashboard: { hora: number, datos: any } | null = null
async function dashboard(refrescar = false) {
    if (!refrescar && cacheDashboard && Date.now() - cacheDashboard.hora < 2 * 60_000) return cacheDashboard.datos
    if (!process.env.JIRA_EMAIL || !process.env.JIRA_API_TOKEN) throw new Error('Faltan JIRA_EMAIL y/o JIRA_API_TOKEN en .env.local.')
    const lista = agentes().filter((a: any) => /^[A-Z]+-\d+$/.test(a.te || ''))
    const claves = [...new Set(lista.map((a: any) => a.te))]
    const issues: any[] = []
    for (let i = 0; i < claves.length; i += 40) {
        const grupo = claves.slice(i, i + 40).join(', ')
        issues.push(...await buscarJira(`key in (${grupo}) OR parent in (${grupo})`, 'summary,status,issuetype,parent,issuelinks,created'))
    }
    const porClave = new Map(issues.map(i => [i.key, i]))
    const esBug = (t: string) => /^(error|bug)$/i.test(t || '')
    // «C-01 | …», «QA-FIN-01 | …», «NG-C-39 | …» → el código del caso (lo que va antes de la primera «|»).
    const numero = (resumen: string) => { const m = /^\s*([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)\s*\|/.exec(resumen || ''); return m ? m[1] : '' }
    const agentesDash = lista.map((a: any) => {
        const te = porClave.get(a.te)
        if (!te) return { clave: a.clave, nombre: a.nombre, te: a.te, historia: a.historia || '', error: `No encuentro ${a.te} en Jira.` }
        const subs = issues.filter(i => i.fields?.parent?.key === a.te)
        const casos = subs.map(i => ({ jira: i.key, id: numero(i.fields?.summary) || i.key, titulo: String(i.fields?.summary || '').replace(/^\s*[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\s*\|\s*/, ''), estado: String(i.fields?.status?.name || '').toUpperCase() }))
        const bugs = new Map<string, any>()
        for (const i of [te, ...subs]) for (const l of i.fields?.issuelinks ?? []) {
            const o = l.outwardIssue ?? l.inwardIssue
            if (o && esBug(o.fields?.issuetype?.name) && !bugs.has(o.key)) bugs.set(o.key, { clave: o.key, resumen: o.fields?.summary ?? '', estado: o.fields?.status?.name ?? '', categoria: o.fields?.status?.statusCategory?.name ?? '' })
        }
        const historia = a.historia || (/^\s*([A-Z]+-\d+)\s*\|/.exec(te.fields?.summary || '')?.[1] ?? '')
        return { clave: a.clave, nombre: a.nombre, te: a.te, historia, estadoTe: te.fields?.status?.name ?? '', casos, bugs: [...bugs.values()].sort((x, y) => Number(x.clave.split('-')[1]) - Number(y.clave.split('-')[1])) }
    })
    const datos = { corte: new Date().toISOString(), jira: (process.env.JIRA_URL || 'https://goes-org.atlassian.net').replace(/\/$/, ''), agentes: agentesDash, sinTe: agentes().filter((a: any) => !/^[A-Z]+-\d+$/.test(a.te || '')).map((a: any) => a.nombre) }
    cacheDashboard = { hora: Date.now(), datos }
    return datos
}

const correrNode = (args: string[]) => new Promise<{ codigo: number | null, salida: string }>((ok) => {
    const p = spawn(process.execPath, args, { cwd: RAIZ, env: process.env })
    let salida = ''
    p.stdout?.on('data', (c) => { salida += c }); p.stderr?.on('data', (c) => { salida += c })
    const reloj = setTimeout(() => p.kill(), 5 * 60_000)
    p.on('close', (codigo) => { clearTimeout(reloj); ok({ codigo, salida }) })
})

function sincronizarJira() {
    if (sincronizando) return sincronizando
    sincronizando = (async () => {
        const avisos: string[] = []
        let cambios = 0
        if (!process.env.JIRA_EMAIL || !process.env.JIRA_API_TOKEN) {
            sincronizacion = { hora: new Date().toISOString(), avisos, cambios, error: 'Faltan JIRA_EMAIL y/o JIRA_API_TOKEN en .env.local: no se pudo validar en Jira.' }
            return sincronizacion
        }
        const proyecto = (process.env.JIRA_PROYECTO || 'GOOG').replace(/[^A-Z0-9]/gi, '')
        // 1) Test Execution que ya existe en Jira y esta computadora no conoce.
        for (const a of agentes() as any[]) {
            if (a.tipo === 'portal' || a.te || !/^[A-Z]+-\d+$/.test(a.historia || '')) continue
            try {
                const [te] = await buscarJira(`project = ${proyecto} AND issuetype = "Test Execution" AND issue in linkedIssues(${a.historia}) ORDER BY created ASC`, 'summary,reporter,created')
                if (!te?.key) continue
                const creados = leerJson(ARCHIVO_TE, {})
                creados[a.clave] = { te: te.key, nombre: te.fields?.summary ?? '', agente: a.nombre, historia: a.historia, creado: te.fields?.created ?? '', por: te.fields?.reporter?.displayName ?? '', encontradoEnJira: new Date().toISOString() }
                fs.writeFileSync(ARCHIVO_TE, JSON.stringify(creados, null, 2))
                avisos.push(`${a.nombre}: se encontró en Jira su Test Execution ${te.key}${te.fields?.reporter?.displayName ? ` (creado por ${te.fields.reporter.displayName})` : ''}.`)
                cambios++
            } catch (e: any) { avisos.push(`${a.nombre}: no se pudo buscar su Test Execution en Jira (${e.message})`) }
        }
        // 2) Sub Tests de Jira que todavía no están en el paso 3. Durante una ejecución no se importa.
        // Claves de Jira que ya usan las otras suites del proyecto (p. ej. estrés, GOOG-296 a 299):
        // esos Sub Tests ya tienen su caso y no se duplican.
        const otrasSuites = new Set<string>()
        const recorrer = (carpeta: string) => {
            for (const e of fs.existsSync(carpeta) ? fs.readdirSync(carpeta, { withFileTypes: true }) : []) {
                const ruta = path.join(carpeta, e.name)
                if (e.isDirectory()) { if (ruta !== CARPETA_JIRA) recorrer(ruta) }
                else if (/\.(ts|json)$/.test(e.name)) for (const m of fs.readFileSync(ruta, 'utf8').matchAll(/\b[A-Z]+-\d+\b/g)) otrasSuites.add(m[0])
            }
        }
        recorrer(path.join(RAIZ, 'test', 'Casos de prueba'))
        for (const a of agentes() as any[]) {
            if (a.tipo === 'portal' || !/^[A-Z]+-\d+$/.test(a.te || '')) continue
            try {
                const subtests = await buscarJira(`parent = ${a.te} ORDER BY key ASC`, 'summary')
                if (!subtests.length) continue
                const yaEstan = new Set((leerJson(path.join(CARPETA_JIRA, `casos-jira-${a.clave}.json`), {}).casos ?? []).map((c: any) => c.jira))
                const faltan = subtests.filter((s: any) => !yaEstan.has(s.key) && !otrasSuites.has(s.key))
                if (!faltan.length) continue
                if (proceso) { avisos.push(`${a.nombre}: ${faltan.length} Sub Test/s nuevo/s en ${a.te}; se agregan al terminar la ejecución en curso (pulse «Actualizar lista»).`); continue }
                const args = ['scripts/importar-jira.mts', '--agente', a.clave, '--te', a.te, '--solo-nuevos', '--claves', faltan.map((s: any) => s.key).join(',')]
                if (a.prefijo) args.push('--prefijo', a.prefijo)
                const r = await correrNode(args)
                const despues = new Set((leerJson(path.join(CARPETA_JIRA, `casos-jira-${a.clave}.json`), {}).casos ?? []).map((c: any) => c.jira))
                const agregados = faltan.filter((s: any) => despues.has(s.key)).length
                if (agregados) { cambios++; avisos.push(`${a.nombre}: ${agregados} caso/s de ${a.te} agregado/s al paso 3, listos para ejecutar.`) }
                if (agregados < faltan.length) {
                    const motivo = (r.salida.match(/⚠️[\s\S]*$/)?.[0] ?? r.salida.trim().split('\n').pop() ?? '').replace(/\s+/g, ' ').slice(0, 300)
                    avisos.push(`${a.nombre}: ${faltan.length - agregados} Sub Test/s de ${a.te} no se pudieron agregar. ${motivo}`)
                }
            } catch (e: any) { avisos.push(`${a.nombre}: no se pudieron leer los Sub Tests de ${a.te} (${e.message})`) }
        }
        if (cambios) cacheCasos = null
        sincronizacion = { hora: new Date().toISOString(), avisos, cambios }
        return sincronizacion
    })().finally(() => { sincronizando = null })
    return sincronizando
}

// Última vista previa de evidencia para Jira por agente: solo esos casos se pueden subir.
const previaJira = new Map<string, Set<string>>()
// Casos de la vista previa cuyo Sub Test se puede pasar a PASADO (último resultado PASADO, con evidencia).
const previaEstado = new Map<string, Set<string>>()

// ---------- Generar casos desde un documento (npm run generar) ----------
// El documento llega desde el navegador (no hace falta la ruta: sirve cualquier
// carpeta, también las de Google Drive para escritorio) y se guarda en .panel/generar.
const GENERAR = path.join(RAIZ, '.panel', 'generar')

// «Casos ya creados en Jira»: la vista previa del paso 2 se guarda («preparado») para que el Excel y la
// confirmación usen EXACTAMENTE los mismos casos y textos.
const archivoPreparado = (clave: string) => path.join(GENERAR, `preparado-${clave}.json`)
// Agentes a los que no se les quitan «Criterios del juez» ni «Fuente» (su «Fuente» es de la matriz).
const LIMPIAR_EXCLUIDOS = new Set((process.env.LIMPIAR_EXCLUIDOS ?? 'sas,finanzas').split(',').map(x => x.trim().toLowerCase()).filter(Boolean))
async function excelPreparado(prep: any, agente: any): Promise<Buffer> {
    const libro = new ExcelJS.Workbook()
    libro.creator = 'Geminis QA'
    const hoja = libro.addWorksheet('Actualizar en Jira', { views: [{ state: 'frozen', ySplit: 4 }] })
    const columnas = [['Caso', 9], ['Sub Test', 12], ['Estado en Jira', 14], ['Pregunta (antes)', 38], ['Pregunta (después)', 38],
        ['Resultado esperado (antes)', 48], ['Resultado esperado (después)', 48], ['Criterios del juez (antes)', 42], ['Criterios del juez (después: se quitan)', 30], ['Origen del cambio', 26], ['Qué cambia', 22]] as const
    hoja.columns = columnas.map(([, ancho]) => ({ width: ancho }))
    hoja.mergeCells(1, 1, 1, columnas.length)
    hoja.getCell(1, 1).value = `Actualización de casos en Jira · ${agente.nombre} (${agente.te})`
    hoja.getCell(1, 1).font = { bold: true, size: 14, color: { argb: 'FF1B2A4A' } }
    hoja.mergeCells(2, 1, 2, columnas.length)
    hoja.getCell(2, 1).value = `Vista previa ${prep.id} · ${new Date(prep.fecha).toLocaleString('es-SV')} · ${prep.por} · ${prep.casos.length} caso/s. Al confirmar se actualizan exactamente estos casos con estos textos (los que estén en PASADO en Jira en ese momento no se tocan).`
    hoja.getCell(2, 1).font = { italic: true, size: 10, color: { argb: 'FF5B6472' } }
    const cab = hoja.getRow(4)
    columnas.forEach(([t], i) => { const c = cab.getCell(i + 1); c.value = t; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B2A4A' } }; c.alignment = { vertical: 'middle', wrapText: true } })
    cab.height = 30
    const lista = (v: string[]) => (v ?? []).map((x, i) => `${i + 1}. ${x}`).join('\n')
    for (const c of prep.casos) {
        const pAntes = c.preguntaAntes ?? '', pDespues = c.pregunta || pAntes
        const crAntes = lista(c.criteriosAntes), crDespues = ''   // los criterios ya no se guardan en Jira
        const cambia = [pDespues !== pAntes && 'pregunta', c.esperado !== c.esperadoAntesTexto && 'resultado esperado', crAntes && 'se quitan los criterios'].filter(Boolean).join(', ')
        const fila = hoja.addRow([c.codigo, c.jira, c.estado || '', pAntes, pDespues, c.esperadoAntesTexto ?? '', c.esperado, crAntes, crDespues, c.fuente || '', cambia])
        fila.alignment = { vertical: 'top', wrapText: true }
        const marcar = (col: number, si: boolean) => { if (si) fila.getCell(col).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF4D6' } } }
        marcar(5, pDespues !== pAntes); marcar(7, c.esperado !== c.esperadoAntesTexto); marcar(9, crDespues !== crAntes)
    }
    hoja.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: columnas.length } }
    return Buffer.from(await libro.xlsx.writeBuffer())
}
const leerBinario = (req: http.IncomingMessage, max: number) => new Promise<Buffer | null>((ok) => {
    const partes: Buffer[] = []
    let total = 0
    req.on('data', (c: Buffer) => { total += c.length; if (total > max) { ok(null); req.destroy() } else partes.push(c) })
    req.on('end', () => ok(Buffer.concat(partes)))
})
const nombreSeguro = (n: string) => path.basename(n).replace(/[^\w.\- áéíóúñÁÉÍÓÚÑ]/g, '_').slice(0, 120)

// ---------- juez: Claude (suscripción) o Groq ----------
// JUEZ_PROVEEDOR en .env.local da el valor inicial del selector «Juez» del panel (auto si no está).
// Se revisa si esta computadora tiene Claude Code con sesión (`claude auth status`, código 0 = sí);
// el resultado se guarda 2 minutos para no ejecutarlo en cada refresco del panel.
let estadoClaude: { listo: boolean, motivo: string, hora: number } | null = null
let revisandoClaude: Promise<void> | null = null
function revisarClaude(): Promise<void> {
    revisandoClaude ??= new Promise<void>(fin => {
        const comando = process.env.CLAUDE_COMANDO || 'claude'
        const entorno = { ...process.env }
        delete entorno.ANTHROPIC_API_KEY
        delete entorno.ANTHROPIC_AUTH_TOKEN
        let salida = '', listo = false
        const terminar = (ok: boolean, motivo: string) => { if (listo) return; listo = true; estadoClaude = { listo: ok, motivo, hora: Date.now() }; revisandoClaude = null; fin() }
        try {
            const hijo = spawn(`"${comando}" auth status`, { shell: true, env: entorno, windowsHide: true })
            const reloj = setTimeout(() => { hijo.kill(); terminar(false, 'Claude Code no respondió al revisar la sesión.') }, 20_000)
            hijo.stdout?.on('data', d => salida += d)
            hijo.stderr?.on('data', d => salida += d)
            hijo.on('error', () => { clearTimeout(reloj); terminar(false, 'Claude Code no está instalado en esta computadora.') })
            hijo.on('close', codigo => {
                clearTimeout(reloj)
                if (codigo === 0) return terminar(true, 'Claude Code con sesión iniciada.')
                if (/not recognized|not found|no se reconoce|no se encontr/i.test(salida)) return terminar(false, 'Claude Code no está instalado en esta computadora.')
                if (/unknown command|did you mean/i.test(salida)) return terminar(false, 'Actualice Claude Code («claude update»): esta versión no puede revisar la sesión.')
                terminar(false, 'Claude Code no tiene una sesión iniciada (en una terminal: claude auth login).')
            })
        } catch { terminar(false, 'Claude Code no está instalado en esta computadora.') }
    })
    return revisandoClaude
}
function juezActual(refrescar = false) {
    if (refrescar || !estadoClaude || Date.now() - estadoClaude.hora > 120_000) void revisarClaude()
    const pedido = (['claude', 'groq', 'auto'] as const).find(p => p === (process.env.JUEZ_PROVEEDOR ?? '').trim().toLowerCase()) ?? 'auto'
    const generar = (['claude', 'groq', 'auto'] as const).find(p => p === (process.env.GENERAR_PROVEEDOR ?? '').trim().toLowerCase()) ?? 'auto'
    return {
        predeterminado: pedido, generarPredeterminado: generar,
        claude: { listo: !!estadoClaude?.listo, revisado: !!estadoClaude, motivo: estadoClaude?.motivo ?? 'Revisando Claude Code…', modelo: process.env.CLAUDE_MODELO || 'sonnet' },
        groq: { listo: !!(process.env.GROQ_API_KEY || '').trim(), modelo: process.env.GROQ_MODEL || 'openai/gpt-oss-120b' }
    }
}

// ---------- servidor ----------
const VERSION_PANEL = '2026-12-22g'   // debe coincidir con VERSION en panel.html
const PAGINA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'panel.html')

const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host}`)
    try {
        if (req.method === 'GET' && url.pathname === '/') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
            return res.end(fs.readFileSync(PAGINA))
        }
        if (url.pathname === '/api/estado') return responder(res, 200, { usuario: USUARIO, agentes: agentes().map(a => ({ ...a, excel: !!excelDe(a.clave) })), ejecucion: resumen(), scripts: scripts(), registro: REGISTRO, version: VERSION_PANEL, dashboard: !!(process.env.DASHBOARD_CARPETA || '').trim(), sincronizacion, juez: juezActual(url.searchParams.has('juez')) })
        if (url.pathname === '/api/casos') {
            // «Actualizar lista» valida antes en Jira (Test Execution y Sub Tests nuevos).
            if (url.searchParams.has('refrescar')) await sincronizarJira()
            return responder(res, 200, await casosConJira(url.searchParams.has('refrescar')))
        }
        if (url.pathname === '/api/sincronizar') return responder(res, 200, await sincronizarJira())
        if (url.pathname === '/api/historial') return responder(res, 200, historialEquipo())
        if (url.pathname === '/api/revisiones') {
            // Correcciones de QA de todo el equipo (carpeta compartida) y, de esta computadora, cuántas
            // ejecuciones calificó el juez por agente.
            // enEsta: el Word/PDF de la revisión está en esta computadora (se puede abrir desde el panel).
            const existe = (rel: string, ext: string) => !!rel && fs.existsSync(path.join(RESULTADOS, ...`${rel}${ext}`.split('/')))
            const equipo = revisionesEquipo().map((r: any) => ({ ...r, enEsta: existe(r.archivo, '.pdf'), evidenciaEnEsta: existe(r.evidencia, '.pdf') }))
            const porAgente: Record<string, { corregidas: number, causas: Record<string, number> }> = {}
            for (const r of equipo) {
                const a = porAgente[r.agente] ??= { corregidas: 0, causas: {} }
                a.corregidas++; for (const c of clavesCausa(r.causa)) a.causas[c] = (a.causas[c] ?? 0) + 1
            }
            return responder(res, 200, { causas: CAUSAS, nombres: NOMBRE_RESULTADO, equipo: equipo.slice(0, 300), porAgente, local: resumenRevisiones(RESULTADOS), registro: REGISTRO })
        }
        if (url.pathname === '/api/smoke') {
            const clave = String(url.searchParams.get('agente') || '')
            if (!agentes().some((a: any) => a.clave === clave)) return responder(res, 404, { error: 'No encuentro ese agente.' })
            return responder(res, 200, casosSmoke(clave))
        }
        if (url.pathname === '/api/dashboard') {
            try { return responder(res, 200, await dashboard(url.searchParams.get('refrescar') === '1')) }
            catch (e: any) { return responder(res, 502, { error: e.message }) }
        }
        if (url.pathname === '/api/bugs-creados') return responder(res, 200, { jira: (process.env.JIRA_URL || 'https://goes-org.atlassian.net').replace(/\/$/, ''), bugs: bugsCreados() })
        if (url.pathname === '/api/bug/captura') {
            // Captura de EVIDENCIA de una ejecución (para verla en el bloque del bug antes de crearlo).
            const h = entradaHistorial(String(url.searchParams.get('id')), String(url.searchParams.get('fecha')))
            if (!h?.archivo) return responder(res, 404, { error: 'Ejecución no encontrada.' })
            const docx = path.join(RESULTADOS, ...`${h.archivo}.docx`.split('/'))
            const c = (await capturasEjecucion(docx, h.id))[Number(url.searchParams.get('n') || 0)]
            if (!c) return responder(res, 404, { error: 'Captura no encontrada.' })
            res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' })
            return res.end(c.datos)
        }
        if (url.pathname === '/api/jira/personas') {
            // Búsqueda de personas para «Asignado» y «QA Assignee» del bug (Jira solo se lee).
            try { return responder(res, 200, await buscarPersonas(url.searchParams.get('q') || '', url.searchParams.has('refrescar'))) }
            catch (e: any) { return responder(res, 502, { error: e.message }) }
        }
        if (url.pathname === '/api/lineas') return responder(res, 200, ejecucion?.lineas ?? [])
        if (url.pathname === '/api/corrida') return responder(res, 200, corridaDePruebas())
        if (url.pathname === '/api/resultados') {
            // Lo que dejó en el historial la última corrida de pruebas (o los últimos 30 casos).
            const historial: any[] = leerJson(path.join(RESULTADOS, 'historial.json'), [])
            // Smoke: su propio historial (Smoke/historial-smoke.json); el de regresión no se toca.
            const smoke: any[] = leerJson(path.join(RESULTADOS, 'Smoke', 'historial-smoke.json'), [])
            const corrida = corridaDePruebas()
            const desde = corrida?.inicio ?? ''
            const esSmoke = /^Smoke/.test(corrida?.titulo ?? '')
            let filas = (esSmoke ? smoke : historial).filter(h => desde && h.fecha >= desde)
            if (!filas.length && !esSmoke) filas = historial.slice(-30)
            filas = filas.reverse()
            // ?todos: la última ejecución de cada caso en todo el historial (para la búsqueda).
            if (url.searchParams.has('todos')) {
                const ultimo = new Map<string, any>()
                for (const h of [...historial, ...smoke]) { const p = ultimo.get(h.id); if (!p || h.fecha >= p.fecha) ultimo.set(h.id, h) }
                filas = [...ultimo.values()].sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 2000)
            }
            return responder(res, 200, filas.map(h => ({ id: h.id, titulo: h.titulo, agente: h.agente, jira: (h.refSuite ?? '').match(/GOOG-\d+/)?.[0] ?? '', estado: h.estado, nota: h.nota ?? null, repeticiones: h.repeticiones ?? '', motivo: (h.errores ?? [])[0] ?? '', archivo: h.archivo ?? '', fecha: h.fecha, juez: h.juez ?? '', revisionQA: h.revisionQA ?? null,
                ...(h.smoke ? { smoke: true, critico: !!h.critico, veredicto: h.veredicto ?? '' } : {}) })))
        }
        if (url.pathname === '/api/eventos') {
            res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
            res.write(`event: estado\ndata: ${JSON.stringify(resumen())}\n\n`)
            oyentes.add(res)
            req.on('close', () => oyentes.delete(res))
            return
        }
        if (url.pathname.startsWith('/evidencia/')) {
            // Word/PDF de la carpeta de resultados (sin salir de ella).
            const relativo = decodeURIComponent(url.pathname.slice('/evidencia/'.length))
            const archivo = path.resolve(RESULTADOS, relativo)
            if (!archivo.startsWith(RESULTADOS + path.sep) || !/\.(pdf|docx)$/i.test(archivo) || !fs.existsSync(archivo)) { res.writeHead(404); return res.end('No encontrado') }
            res.writeHead(200, { 'Content-Type': archivo.endsWith('.pdf') ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(path.basename(archivo))}` })
            return fs.createReadStream(archivo).pipe(res)
        }
        if (url.pathname === '/api/bugs') {
            const pedidos = String(url.searchParams.get('estados') || 'LISTA PARA QA').split('|').filter(e => ESTADOS_BUG.includes(e))
            try {
                const lista = await bugs(pedidos.length ? pedidos : ['LISTA PARA QA'], url.searchParams.get('refrescar') === '1')
                return responder(res, 200, { estados: ESTADOS_BUG, jira: (process.env.JIRA_URL || 'https://goes-org.atlassian.net').replace(/\/$/, ''), bugs: lista })
            } catch (e: any) { return responder(res, 502, { error: e.message }) }
        }
        if (url.pathname === '/api/jira-evidencia') {
            // Vista previa de la evidencia PASADO que se podría subir (Jira solo se lee).
            const agente = agentes().find(a => a.clave === url.searchParams.get('agente'))
            if (!agente) return responder(res, 400, { error: 'Elija un agente en «Ejecutar».' })
            const archivo = path.join(RAIZ, '.panel', `jira-evidencia-${agente.clave}.json`)
            fs.mkdirSync(path.dirname(archivo), { recursive: true })
            fs.rmSync(archivo, { force: true })
            const salida = await new Promise<string>((ok) => {
                const p = spawn(process.execPath, ['scripts/adjuntar-evidencia-jira.mts', '--agente', agente.clave, '--estados', 'PASADO,CON ERROR', '--json', archivo], { cwd: RAIZ, env: process.env })
                let texto = ''
                p.stdout?.on('data', (c) => { texto += c }); p.stderr?.on('data', (c) => { texto += c })
                const reloj = setTimeout(() => p.kill(), 120_000)
                p.on('close', () => { clearTimeout(reloj); ok(texto) })
            })
            if (!fs.existsSync(archivo)) return responder(res, 502, { error: (salida.match(/❌.*$/m)?.[0] ?? salida.trim().split('\n').pop() ?? 'No se pudo preparar la vista previa.').replace(/^❌\s*/, '') })
            const datos = leerJson(archivo, { filas: [] })
            previaJira.set(agente.clave, new Set((datos.filas ?? []).filter((f: any) => f.estado === 'listo').map((f: any) => f.id)))
            previaEstado.set(agente.clave, new Set((datos.filas ?? []).filter((f: any) => f.estadoPropuesto === 'PASADO').map((f: any) => f.id)))
            return responder(res, 200, { agente: agente.nombre, jira: (process.env.JIRA_URL || 'https://goes-org.atlassian.net').replace(/\/$/, ''), ...datos })
        }
        if (url.pathname === '/api/generar/actualizar-excel') {
            const agente = agentes().find(a => a.clave === url.searchParams.get('agente'))
            const prep = agente ? leerJson(archivoPreparado(agente.clave), null) : null
            if (!agente || !prep || prep.id !== url.searchParams.get('id')) return responder(res, 404, { error: 'La vista previa ya no existe: vuelva a preparar los casos.' })
            const datos = await excelPreparado(prep, agente)
            res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="actualizar-en-jira-${agente.clave}-${prep.id}.xlsx"`, 'Content-Length': datos.length })
            return res.end(datos)
        }
        if (url.pathname === '/api/generar/jira') {
            // «Casos ya creados en Jira» (lo último que se leyó de Jira para ese agente).
            const clave = String(url.searchParams.get('agente') || '').replace(/[^a-z0-9]/g, '')
            const datos = leerJson(path.join(GENERAR, `jira-${clave}.json`), {})
            return responder(res, 200, datos.leido ? { ...datos, limpiarExcluido: LIMPIAR_EXCLUIDOS.has(clave) } : datos)
        }
        if (url.pathname === '/api/generar/propuesta') {
            const clave = String(url.searchParams.get('agente') || '').replace(/[^a-z0-9]/g, '')
            return responder(res, 200, leerJson(path.join(GENERAR, `propuesta-${clave}.json`), {}))
        }
        if (req.method !== 'POST') { res.writeHead(404); return res.end() }

        if (url.pathname === '/api/generar/documento') {
            const agente = agentes().find(a => a.clave === url.searchParams.get('agente'))
            const nombre = nombreSeguro(url.searchParams.get('nombre') || '')
            if (!agente) return responder(res, 400, { error: 'Elija un agente.' })
            if ((agente as any).tipo === 'portal') return responder(res, 400, { error: `${agente.nombre} es una pantalla del portal: sus casos se generan «Desde la HU de Jira».` })
            if (!/\.(pdf|docx|txt|md)$/i.test(nombre)) return responder(res, 400, { error: 'Use un PDF o un Word (.docx). Un Google Docs se descarga como PDF o Word.' })
            if (proceso) return responder(res, 409, { error: 'Ya hay una ejecución en curso. Espere a que termine o deténgala.' })
            const datos = await leerBinario(req, 25 * 1024 * 1024)
            if (!datos?.length) return responder(res, 400, { error: 'El documento está vacío o pesa más de 25 MB.' })
            const carpeta = path.join(GENERAR, 'documentos')
            fs.mkdirSync(carpeta, { recursive: true })
            const guardado = `${agente.clave}-${new Date().toISOString().replace(/[:.]/g, '-')}-${nombre}`
            const ruta = path.join(carpeta, guardado)
            fs.writeFileSync(ruta, datos)
            // El documento adicional (opcional) se sube primero y solo se guarda; la ficha sube después y arranca el análisis.
            if (url.searchParams.get('parte') === 'adicional') return responder(res, 200, { archivo: guardado })
            let adicional = ''
            const archivoAdicional = path.basename(String(url.searchParams.get('adicional') || ''))
            if (archivoAdicional) {
                const rutaAdicional = path.join(carpeta, archivoAdicional)
                if (!archivoAdicional.startsWith(`${agente.clave}-`) || nombreSeguro(archivoAdicional) !== archivoAdicional || !fs.existsSync(rutaAdicional)) return responder(res, 400, { error: 'No encuentro el documento adicional: vuelva a elegirlo.' })
                adicional = ` --adicional "${rutaAdicional}" --nombre-adicional "${nombreSeguro(url.searchParams.get('nombreAdicional') || archivoAdicional)}"`
            }
            // Quién genera los casos (selector del panel): auto | claude | groq.
            const quien = String(url.searchParams.get('quien') || '')
            const envGenera: Record<string, string> = ['auto', 'claude', 'groq'].includes(quien) ? { GENERAR_PROVEEDOR: quien } : {}
            // HU de Jira (opcional): además de la ficha, casos para cada criterio de aceptación de la HU.
            const hu = String(url.searchParams.get('hu') || '').trim().toUpperCase()
            if (hu && !/^[A-Z][A-Z0-9]+-\d+$/.test(hu)) return responder(res, 400, { error: `«${hu}» no es una clave de Jira (ej. GOOG-486).` })
            const e = iniciar(`Analizar ${hu ? `ficha + HU ${hu}` : 'documento'} · ${agente.nombre}`, `node scripts/generar-casos.mts --agente ${agente.clave} --documento "${ruta}" --nombre "${nombre}"${adicional}${hu ? ` --hu ${hu}` : ''}`, envGenera, 0, agente.nombre)
            return e ? responder(res, 409, { error: e }) : responder(res, 200, resumen())
        }

        const d = await leerCuerpo(req)

        if (url.pathname === '/api/generar/hu') {
            // Casos desde la historia de usuario de Jira (criterios de aceptación del PO). Jira solo se lee.
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente) return responder(res, 400, { error: 'Elija un agente.' })
            // Pantallas del portal (Inicio de sesión, Registro con Google, Recuperación): casos funcionales desde la HU.
            const hu = String(d.hu || '').trim().toUpperCase()
            if (!/^[A-Z][A-Z0-9]+-\d+$/.test(hu)) return responder(res, 400, { error: 'Escriba la clave de la HU de Jira (ej. GOOG-486).' })
            if (!process.env.JIRA_EMAIL || !process.env.JIRA_API_TOKEN) return responder(res, 400, { error: 'Faltan JIRA_EMAIL y/o JIRA_API_TOKEN en .env.local.' })
            const envGenera: Record<string, string> = ['auto', 'claude', 'groq'].includes(d.quien) ? { GENERAR_PROVEEDOR: d.quien } : {}
            const e = iniciar(`Analizar HU ${hu} · ${agente.nombre}`, `node scripts/generar-casos.mts --agente ${agente.clave} --hu ${hu}`, envGenera, 0, agente.nombre)
            return e ? responder(res, 409, { error: e }) : responder(res, 200, resumen())
        }

        if (url.pathname === '/api/bug/redactar') {
            // Analiza UNA ejecución CON ERROR contra la ficha y redacta el bug. Jira solo se lee.
            const h = entradaHistorial(String(d.id), String(d.fecha))
            if (!h) return responder(res, 404, { error: 'No encuentro esa ejecución en el historial: actualice Resultados.' })
            if (h.estado !== 'CON ERROR') return responder(res, 400, { error: `${h.id} no está CON ERROR${h.revisionQA ? ' (QA corrigió el resultado del juez)' : ''}: no se redacta bug.` })
            const agente = agenteDeEntrada(h)
            if (!agente) return responder(res, 400, { error: `No encuentro el agente «${h.agente}».` })
            const clave = `${h.id}|${h.fecha}`
            if (redactando.has(clave)) return responder(res, 409, { error: `Ya se está redactando el bug de ${h.id}.` })
            const jz = juezActual()
            const quien = ['claude', 'groq'].includes(d.quien) ? d.quien : jz.claude.listo ? 'claude' : 'groq'
            if (quien === 'claude' && !jz.claude.listo) return responder(res, 400, { error: `Claude no está disponible: ${jz.claude.motivo} Elija «Groq» en «Juez».` })
            if (quien === 'groq' && !jz.groq.listo) return responder(res, 400, { error: 'Falta GROQ_API_KEY en .env.local: elija «Claude» en «Juez».' })
            redactando.add(clave)
            try {
                console.log(`🐞 Redactando el bug de ${h.id} con ${quien === 'claude' ? 'Claude' : 'Groq'}…`)
                const datos = await datosEjecucion({ resultados: RESULTADOS, raiz: RAIZ, entrada: h, clave: agente.clave })
                const r = await redactarBug(datos, { raiz: RAIZ, proveedor: quien })
                const previa = await previaCrear().catch((e: any) => ({ error: e.message }))
                borradoresBug.set(clave, { hora: Date.now() })
                console.log(`🐞 ${h.id}: ${r.veredicto}${r.bug ? ` · «${r.bug.titulo}»` : ' · sin bug'}`)
                return responder(res, 200, { ...r, id: h.id, fecha: h.fecha, subtest: datos.jira, agente: h.agente, pdf: datos.pdf ? path.basename(datos.pdf) : '', previa, creados: bugsCreados().filter((b: any) => b.id === h.id) })
            } catch (e: any) { return responder(res, 502, { error: e?.message ?? String(e) }) }
            finally { redactando.delete(clave) }
        }

        if (url.pathname === '/api/bug/crear') {
            // Solo después de «Vista previa: crear bug» y «Confirmar» en el panel.
            if (d.confirmar !== true) return responder(res, 400, { error: 'Falta la confirmación.' })
            const h = entradaHistorial(String(d.id), String(d.fecha))
            if (!h) return responder(res, 404, { error: 'No encuentro esa ejecución en el historial.' })
            if (h.estado !== 'CON ERROR') return responder(res, 400, { error: `${h.id} ya no está CON ERROR: no se crea el bug.` })
            const clave = `${h.id}|${h.fecha}`
            if (!borradoresBug.has(clave)) return responder(res, 409, { error: 'Primero pulse «Redactar bug» para esta ejecución.' })
            const titulo = String(d.titulo || '').replace(/\s+/g, ' ').trim()
            const descripcion = String(d.descripcion || '').trim(), esperado = String(d.esperado || '').trim()
            if (titulo.length < 8 || titulo.length > 250) return responder(res, 400, { error: 'Escriba el título del bug (8 a 250 caracteres).' })
            if (descripcion.length < 20) return responder(res, 400, { error: 'Escriba la descripción del bug.' })
            if (esperado.length < 10) return responder(res, 400, { error: 'Escriba el resultado esperado.' })
            const prioridad = ['Highest', 'High', 'Medium', 'Low'].includes(d.prioridad) ? d.prioridad : 'Medium'
            const repetido = bugsCreados().find((b: any) => b.id === h.id && b.ejecucion === h.fecha)
            if (repetido && d.otroMas !== true) return responder(res, 409, { error: `Ya se creó ${repetido.bug} para esta misma ejecución de ${h.id}.` })
            const agente = agenteDeEntrada(h)
            const datos = await datosEjecucion({ resultados: RESULTADOS, raiz: RAIZ, entrada: h, clave: agente?.clave ?? '' })
            try {
                const cuenta = (v: any) => /^[\w:-]{10,128}$/.test(String(v ?? '')) ? String(v) : ''
                if ((d.asignado && !cuenta(d.asignado)) || (d.qa && !cuenta(d.qa))) return responder(res, 400, { error: 'La persona elegida para Asignado o QA Assignee no es válida: elíjala de la lista.' })
                const fechaEjec = new Date(h.fecha).toLocaleString('es-SV', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                // EVIDENCIA elegida en el panel: capturas sugeridas que se dejaron ({ n }) e imágenes agregadas
                // ({ imagen: base64 JPG/PNG }), en orden. Sin la lista, van todas las sugeridas (como antes).
                let evidencia: { n?: number, imagen?: Buffer, tipo?: string }[] | undefined
                if (Array.isArray(d.evidencia)) {
                    if (d.evidencia.length > 15) return responder(res, 400, { error: 'Máximo 15 imágenes de EVIDENCIA por bug.' })
                    evidencia = []
                    for (const e of d.evidencia) {
                        if (Number.isInteger(e?.n) && e.n >= 0 && e.n < 50) { evidencia.push({ n: e.n }); continue }
                        const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(e?.imagen ?? ''))
                        if (!m) return responder(res, 400, { error: 'Una imagen agregada no es JPG ni PNG: quítela y vuelva a agregarla.' })
                        const imagen = Buffer.from(m[2], 'base64')
                        if (imagen.length > 10e6) return responder(res, 400, { error: 'Una imagen agregada pesa más de 10 MB.' })
                        evidencia.push({ imagen, tipo: m[1] })
                    }
                }
                const r = await crearBug({ titulo, descripcion, esperado, prioridad, subtest: datos.jira, pdf: datos.pdf, docx: datos.docx, caso: h.id, agente: h.agente, ejecucion: fechaEjec, asignado: cuenta(d.asignado), qa: cuenta(d.qa), fallido: d.fallido !== false, evidencia })
                borradoresBug.delete(clave)
                try {
                    fs.mkdirSync(REGISTRO, { recursive: true })
                    const propios = leerJson(archivoBugs(), [])
                    propios.push({ id: h.id, agente: h.agente, subtest: datos.jira, ejecucion: h.fecha, bug: r.clave, titulo, prioridad, asignado: r.asignado, qa: r.qa, por: USUARIO, creado: new Date().toISOString() })
                    fs.writeFileSync(archivoBugs(), JSON.stringify(propios.slice(-2000), null, 2))
                } catch (e) { r.avisos.push('El bug se creó, pero no se pudo guardar en el registro del equipo.') }
                console.log(`🐞 Bug creado: ${r.clave} (${h.id} · ${datos.jira})${r.avisos.length ? ` · ⚠️ ${r.avisos.join(' · ')}` : ''}`)
                return responder(res, 200, r)
            } catch (e: any) { return responder(res, 502, { error: `No se creó el bug: ${e?.message ?? e}. Revise en Jira antes de intentar de nuevo.` }) }
        }

        if (url.pathname === '/api/revision-qa/jira') {
            // Reintento (o primera vez) de llevar a Jira una corrección a «Pasa» que todavía no está ahí.
            if (d.confirmar !== true) return responder(res, 400, { error: 'Falta la confirmación.' })
            const h = entradaHistorial(String(d.id), String(d.fecha))
            if (h?.revisionQA?.resultado !== 'PASADO') return responder(res, 400, { error: 'Solo se lleva a Jira una corrección a «Pasa».' })
            if (h.revisionQA.jira?.comentario) return responder(res, 409, { error: `Ya se actualizó Jira (${h.revisionQA.jira.subtest}).` })
            const subtest = (h.refSuite ?? '').match(/[A-Z][A-Z0-9]*-\d+/)?.[0] ?? ''
            if (!subtest) return responder(res, 400, { error: 'Este caso no tiene Sub Test de Jira.' })
            const pdfRevision = h.revisionQA.archivo ? path.join(RESULTADOS, ...`${h.revisionQA.archivo}.pdf`.split('/')) : ''
            let jira: any
            try { jira = await actualizarJiraPorRevision({ subtest, entrada: h, pdf: pdfRevision }) }
            catch (e: any) { jira = { subtest, camino: [], adjunto: '', comentario: false, error: `No se pudo actualizar Jira: ${e?.message ?? e}`, fecha: new Date().toISOString() } }
            anotarJiraRevision(RESULTADOS, h.id, h.fecha, jira)
            console.log(`🔗 ${h.id} → ${subtest}: ${jira.camino.length ? jira.camino.join(' → ') : 'sin cambio de estado'}${jira.comentario ? ' · comentario de QA' : ''}${jira.error ? ` · ⚠️ ${jira.error}` : ''}`)
            return responder(res, jira.comentario ? 200 : 502, jira.comentario ? { ok: true, jira } : { error: jira.error })
        }

        if (url.pathname === '/api/revision-qa' || url.pathname === '/api/revision-qa/deshacer') {
            // QA corrige (o deshace la corrección de) el resultado que dio el juez en una ejecución.
            if (proceso) return responder(res, 409, { error: 'Hay una ejecución en curso: espere a que termine para corregir resultados (el reporte escribe el mismo historial).' })
            try {
                if (url.pathname.endsWith('/deshacer')) {
                    // «Deshacer» solo mientras la corrección NO se ha subido a Jira (decisión de QA, 18 dic 2026):
                    // una vez en Jira, el Sub Test y su comentario son el registro oficial y no se revierten.
                    const jiraAntes = entradaHistorial(String(d.id), String(d.fecha))?.revisionQA?.jira
                    if (jiraAntes?.comentario) return responder(res, 409, { error: `Esta corrección ya se subió a Jira (${jiraAntes.subtest}): ya no se puede deshacer.` })
                    const entrada = deshacerRevision(RESULTADOS, String(d.id), String(d.fecha), USUARIO)
                    guardarRevisionEquipo({ accion: 'deshacer', id: entrada.id, agente: entrada.agente, ejecucion: entrada.fecha, por: USUARIO, fecha: new Date().toISOString() })
                    cacheCasos = null
                    console.log(`↩️  Corrección de QA deshecha: ${entrada.id} vuelve a ${entrada.estado} (resultado del juez)`)
                    return responder(res, 200, { ok: true, entrada })
                }
                const r = await registrarRevision({
                    carpeta: RESULTADOS, id: String(d.id), fecha: String(d.fecha), resultado: d.resultado, causa: String(d.causa ?? ''), motivo: String(d.motivo ?? ''),
                    por: USUARIO, plantilla: process.env.PLANTILLA_REPORTE, elaboradoPor: process.env.QA_NOMBRE, pie: process.env.PIE_REPORTE
                })
                // Jira: solo si QA corrigió a «Pasa», el caso tiene Sub Test y la persona lo confirmó en el panel.
                let jira: any = null
                const subtest = (r.entrada.refSuite ?? '').match(/[A-Z][A-Z0-9]*-\d+/)?.[0] ?? ''
                if (r.entrada.revisionQA && d.resultado === 'PASADO' && d.jira === true && d.confirmarJira === true) {
                    if (!subtest) r.avisos.push('Este caso no tiene Sub Test de Jira: no se actualizó Jira.')
                    else {
                        const pdfRevision = r.entrada.revisionQA.archivo ? path.join(RESULTADOS, ...`${r.entrada.revisionQA.archivo}.pdf`.split('/')) : ''
                        try {
                            jira = await actualizarJiraPorRevision({ subtest, entrada: r.entrada, pdf: pdfRevision })
                            if (!jira.adjunto) r.avisos.push('No se encontró el PDF de la revisión: en Jira no se adjuntó.')
                            if (jira.error) r.avisos.push(jira.error)
                        } catch (e: any) {
                            jira = { subtest, camino: [], adjunto: '', comentario: false, error: `No se pudo actualizar Jira: ${e?.message ?? e}`, fecha: new Date().toISOString() }
                            r.avisos.push(jira.error)
                        }
                        r.entrada = anotarJiraRevision(RESULTADOS, r.entrada.id, r.entrada.fecha, jira) ?? r.entrada
                        console.log(`🔗 ${r.entrada.id} → ${subtest}: ${jira.camino.length ? jira.camino.join(' → ') : 'sin cambio de estado'}${jira.comentario ? ' · comentario de QA' : ''}${jira.adjunto ? ' · PDF' : ''}${jira.error ? ` · ⚠️ ${jira.error}` : ''}`)
                    }
                }
                const q = r.entrada.revisionQA
                if (q) guardarRevisionEquipo({ accion: 'corregir', id: r.entrada.id, titulo: r.entrada.titulo, agente: r.entrada.agente, jira: (r.entrada.refSuite ?? '').match(/GOOG-\d+/)?.[0] ?? '', ejecucion: r.entrada.fecha, nota: r.entrada.nota ?? null, juez: r.entrada.juez ?? '', estadoJuez: q.estadoJuez, resultado: q.resultado, causa: q.causa, causaTexto: q.causaTexto, motivo: q.motivo, explicacion: explicacionQA(q), archivo: q.archivo ?? '', evidencia: r.entrada.archivo ?? '', por: q.por, fecha: q.fecha, ...(jira ? { jira } : {}) })
                cacheCasos = null
                console.log(`✍️  ${r.entrada.id}: QA corrigió el resultado del juez (${NOMBRE_RESULTADO[q?.estadoJuez] ?? q?.estadoJuez} → ${NOMBRE_RESULTADO[q?.resultado] ?? q?.resultado}). ${r.archivos.map(a => path.basename(a)).join(', ')}${r.avisos.length ? ` · ⚠️ ${r.avisos.join(' · ')}` : ''}`)
                return responder(res, 200, { ok: true, entrada: r.entrada, jira, archivos: r.archivos.map(a => path.relative(RESULTADOS, a).split(path.sep).join('/')), avisos: r.avisos })
            } catch (e: any) { return responder(res, 400, { error: e?.message ?? String(e) }) }
        }

        if (url.pathname === '/api/generar/crear-te') {
            // Crea en Jira el Test Execution de un agente que no tiene (después de la confirmación).
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente) return responder(res, 400, { error: 'Elija un agente.' })
            if ((agente as any).tipo === 'portal') return responder(res, 400, { error: `${agente.nombre} ya tiene su Test Execution (${(agente as any).te || 'del archivo de casos del portal'}).` })
            if (agente.te) return responder(res, 400, { error: `${agente.nombre} ya tiene Test Execution: ${agente.te}.` })
            const nombre = String(d.nombre || '').trim().replace(/\s+/g, ' ')
            if (nombre.length < 5 || nombre.length > 250) return responder(res, 400, { error: 'Escriba el nombre del Test Execution (5 a 250 caracteres).' })
            if (/["%`$<>]/.test(nombre)) return responder(res, 400, { error: 'El nombre no puede llevar comillas dobles ni los caracteres % ` $ < >.' })
            if (d.confirmar !== true) return responder(res, 400, { error: 'Falta la confirmación.' })
            const e = iniciar(`Crear Test Execution · ${agente.nombre}`, `node scripts/generar-casos.mts --agente ${agente.clave} --crear-te --nombre "${nombre}" --confirmar`, {}, 0, agente.nombre)
            return e ? responder(res, 409, { error: e }) : responder(res, 200, resumen())
        }
        if (url.pathname === '/api/generar/limpiar') {
            // Borra solo la propuesta guardada de ese agente en .panel/generar (nada en Jira).
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente) return responder(res, 400, { error: 'Elija un agente.' })
            if (proceso && /^Analizar documento/.test(ejecucion?.titulo ?? '')) return responder(res, 409, { error: 'Hay un análisis en curso: espere a que termine o deténgalo.' })
            fs.rmSync(path.join(GENERAR, `propuesta-${agente.clave}.json`), { force: true })
            fs.rmSync(path.join(GENERAR, `crear-${agente.clave}.json`), { force: true })
            return responder(res, 200, { ok: true })
        }
        if (url.pathname === '/api/generar/quitar' || url.pathname === '/api/generar/restaurar' || url.pathname === '/api/generar/eliminados-respuesta') {
            // Quita casos nuevos de la propuesta del panel o los devuelve. Solo cambia archivos de
            // .panel/generar (la propuesta y la lista de eliminados): no borra ni toca nada en Jira.
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente) return responder(res, 400, { error: 'Elija un agente.' })
            if (proceso && /^(Analizar documento|Crear \d+ caso)/.test(ejecucion?.titulo ?? '')) return responder(res, 409, { error: 'Hay un análisis o una creación en curso: espere a que termine.' })
            const archivo = path.join(GENERAR, `propuesta-${agente.clave}.json`)
            const prop = leerJson(archivo, null)
            if (!prop?.generado) return responder(res, 400, { error: 'No hay propuesta para este agente.' })
            // Lista de eliminados a mano por agente: sobrevive a un nuevo análisis de la ficha.
            const archivoEliminados = path.join(GENERAR, `eliminados-${agente.clave}.json`)
            const eliminados = leerJson(archivoEliminados, []) as any[]
            const normal = (t: string) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim()
            const textoDe = (n: any) => normal((Array.isArray(n.turnos) && n.turnos.length > 1 ? n.turnos : [n.pregunta]).join(' / '))
            const esElMismo = (e: any, n: any) => (n.codigoFicha && e.codigoFicha && e.codigoFicha === n.codigoFicha) || (e.texto && e.texto === textoDe(n))
            const numero = (c: string) => Number(String(c).match(/(\d+)$/)?.[1] ?? 0)
            const devolver = (lista: any[]) => {
                const fuera = lista.map(({ quitado, quitadoPor, reaparecido, eliminadoAntes, eliminadoPor, ...n }: any) => n)
                prop.nuevos = [...(prop.nuevos ?? []), ...fuera].sort((a: any, b: any) => numero(a.codigo) - numero(b.codigo))
                prop.quitados = (prop.quitados ?? []).filter((q: any) => !lista.includes(q))
                // Al volver a cargarlos, dejan de estar en la lista de eliminados.
                fs.writeFileSync(archivoEliminados, JSON.stringify(eliminados.filter(e => !fuera.some(n => esElMismo(e, n))), null, 2))
            }
            if (url.pathname === '/api/generar/quitar') {
                const codigos = new Set((Array.isArray(d.codigos) ? d.codigos : []).map((x: any) => String(x)))
                const quitados = (prop.nuevos ?? []).filter((n: any) => codigos.has(n.codigo))
                if (!quitados.length) return responder(res, 400, { error: 'Ese caso ya no está en la propuesta.' })
                prop.nuevos = (prop.nuevos ?? []).filter((n: any) => !codigos.has(n.codigo))
                const ahora = new Date().toISOString()
                prop.quitados = [...(prop.quitados ?? []), ...quitados.map((n: any) => ({ ...n, quitado: ahora, quitadoPor: USUARIO }))]
                const nuevosEliminados = quitados.filter((n: any) => !eliminados.some(e => esElMismo(e, n)))
                    .map((n: any) => ({ codigoFicha: n.codigoFicha || '', texto: textoDe(n), pregunta: n.pregunta, documento: n.documento || prop.documento || '', fecha: ahora, por: USUARIO }))
                fs.writeFileSync(archivoEliminados, JSON.stringify([...eliminados, ...nuevosEliminados], null, 2))
            } else if (url.pathname === '/api/generar/restaurar') {
                // Todos, o solo los códigos indicados (botón «Restaurar» de cada fila en «Eliminados»).
                const codigos = Array.isArray(d.codigos) ? new Set(d.codigos.map((x: any) => String(x))) : null
                const lista = (prop.quitados ?? []).filter((q: any) => !codigos || codigos.has(q.codigo))
                if (!lista.length) return responder(res, 400, { error: 'No hay casos eliminados para restaurar.' })
                devolver(lista)
                if (!(prop.quitados ?? []).some((q: any) => q.reaparecido)) delete prop.avisoEliminados
            } else {
                // Respuesta a «¿Desea volver a cargar los casos que eliminó antes?»
                if (d.cargar === true) devolver((prop.quitados ?? []).filter((q: any) => q.reaparecido))
                prop.avisoEliminados = d.cargar === true ? 'cargados' : 'no'
            }
            fs.writeFileSync(archivo, JSON.stringify(prop, null, 2))
            return responder(res, 200, prop)
        }
        // «Editar y actualizar en Jira» (casos de «Puede haber cambiado»): máximo 5 por vez y con doble
        // confirmación en el panel (vista previa + «¿Está seguro de que se actualice en Jira?»).
        if (url.pathname === '/api/generar/actualizar-preparar') {
            // Paso 1 → paso 2: congela los casos y textos que se van a subir (vista previa, Excel y confirmación).
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente || !agente.te) return responder(res, 400, { error: 'Elija un agente con Test Execution en Jira.' })
            const lista = new Map<string, any>((leerJson(path.join(GENERAR, `jira-${agente.clave}.json`), {}).casos ?? []).map((c: any) => [c.jira, c]))
            const pedidos = Array.isArray(d.casos) ? d.casos : []
            if (!pedidos.length) return responder(res, 400, { error: 'No hay casos con cambios.' })
            if (pedidos.length > 300) return responder(res, 400, { error: 'Demasiados casos a la vez (máximo 300).' })
            const pasados = pedidos.filter((c: any) => /^\s*pasado\s*$/i.test(lista.get(c?.jira)?.estado ?? ''))
            if (pasados.length) return responder(res, 400, { error: `${pasados.map((c: any) => c.jira).join(', ')}: en PASADO, no se edita${pasados.length === 1 ? '' : 'n'}.` })
            const casos = pedidos.filter((c: any) => lista.has(c?.jira) && String(c?.esperado || '').trim()).map((c: any) => {
                const j = lista.get(c.jira)
                const pregunta = String(c.pregunta || '').replace(/\s+/g, ' ').trim().slice(0, 220)
                return {
                    codigo: j.codigo, jira: j.jira, estado: j.estado || '',
                    ...(pregunta && pregunta !== j.pregunta ? { pregunta } : {}), preguntaAntes: j.pregunta,
                    esperado: String(c.esperado).trim().slice(0, 2000), esperadoAntesTexto: j.esperado ?? '',
                    criterios: (Array.isArray(c.criterios) ? c.criterios : []).map((x: any) => String(x).trim()).filter(Boolean).slice(0, 6), criteriosAntes: j.criterios ?? [],
                    fuente: String(c.fuente || 'edición en el panel').replace(/[\r\n]+/g, ' ').slice(0, 120),
                    esperadoAntes: `${j.esperado ?? ''}${j.criterios?.length ? `\nCriterios del juez:\n${j.criterios.map((x: string, i: number) => `${i + 1}. ${x}`).join('\n')}` : ''}`
                }
            })
            if (casos.length !== pedidos.length) return responder(res, 400, { error: 'Algún caso ya no está en la lista de Jira o no tiene resultado esperado: vuelva a «Leer de Jira».' })
            const prep = { id: new Date().toISOString().replace(/\D/g, '').slice(2, 14), agente: agente.clave, por: USUARIO, fecha: new Date().toISOString(), casos }
            fs.mkdirSync(GENERAR, { recursive: true })
            fs.writeFileSync(archivoPreparado(agente.clave), JSON.stringify(prep, null, 2))
            return responder(res, 200, prep)
        }

        if (url.pathname === '/api/generar/actualizar' && d.preparado) {
            // Confirmación de la vista previa: se suben EXACTAMENTE los casos guardados en el paso 2.
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente || !agente.te) return responder(res, 400, { error: 'Elija un agente con Test Execution en Jira.' })
            if (d.confirmar !== true || d.seguro !== true) return responder(res, 400, { error: 'Falta la doble confirmación.' })
            const prep = leerJson(archivoPreparado(agente.clave), null)
            if (!prep || prep.id !== d.preparado) return responder(res, 409, { error: 'La vista previa cambió o ya se usó: vuelva a preparar los casos.' })
            const archivo = path.join(GENERAR, `actualizar-${agente.clave}.json`)
            fs.writeFileSync(archivo, JSON.stringify({ por: USUARIO, fecha: new Date().toISOString(), preparado: prep.id, ...(prep.casos.length > 5 ? { todos: true } : {}), casos: prep.casos }, null, 2))
            const e = iniciar(`Actualizar ${prep.casos.length} caso/s en Jira · ${agente.nombre}`, `node scripts/generar-casos.mts --agente ${agente.clave} --actualizar "${archivo}" --confirmar`, {}, 0, agente.nombre)
            if (e) return responder(res, 409, { error: e })
            // Una vista previa se usa una sola vez.
            fs.renameSync(archivoPreparado(agente.clave), path.join(GENERAR, `preparado-${agente.clave}-usado-${prep.id}.json`))
            return responder(res, 200, resumen())
        }

        if (url.pathname === '/api/generar/actualizar') {
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente) return responder(res, 400, { error: 'Elija un agente.' })
            if (!agente.te) return responder(res, 400, { error: `${agente.nombre} no tiene Test Execution en Jira.` })
            if (d.confirmar !== true || d.seguro !== true) return responder(res, 400, { error: 'Falta la doble confirmación.' })
            // De 1 en 1, de 5 en 5 o «Todos» (solo la lista de casos ya creados en Jira).
            const todos = d.origen === 'jira' && d.todos === true
            const maximo = todos ? 300 : 5
            if (Array.isArray(d.casos) && d.casos.length > maximo) return responder(res, 400, { error: todos ? `Demasiados casos a la vez (máximo ${maximo}).` : 'Se actualizan como máximo 5 casos por vez (o «Todos»).' })
            // Dos orígenes: «Puede haber cambiado» (propuesta) o «Casos ya creados en Jira» (lista leída de Jira).
            const deJira = d.origen === 'jira'
            const permitidos = new Map<string, any>()
            if (deJira) {
                for (const c of leerJson(path.join(GENERAR, `jira-${agente.clave}.json`), {}).casos ?? []) permitidos.set(c.jira, {
                    codigo: c.codigo, jira: c.jira, estado: c.estado,
                    esperadoJira: `${c.esperado ?? ''}${c.criterios?.length ? `\nCriterios del juez:\n${c.criterios.map((x: string, i: number) => `${i + 1}. ${x}`).join('\n')}` : ''}`
                })
            } else for (const c of leerJson(path.join(GENERAR, `propuesta-${agente.clave}.json`), {}).cambios ?? []) permitidos.set(c.codigo, c)
            const pedidos = Array.isArray(d.casos) ? d.casos : []
            const pasados = pedidos.filter((c: any) => deJira && /^\s*pasado\s*$/i.test(permitidos.get(c?.jira)?.estado ?? ''))
            if (pasados.length) return responder(res, 400, { error: `${pasados.map((c: any) => c.jira).join(', ')} ${pasados.length === 1 ? 'está' : 'están'} en PASADO: no se edita${pasados.length === 1 ? '' : 'n'}.` })
            const casos = pedidos.filter((c: any) => permitidos.has(deJira ? c?.jira : c?.codigo)).map((c: any) => {
                const p = permitidos.get(deJira ? c.jira : c.codigo)
                return {
                    codigo: p.codigo, jira: p.jira,
                    ...(deJira && String(c.pregunta || '').trim() ? { pregunta: String(c.pregunta).replace(/\s+/g, ' ').trim().slice(0, 220) } : {}),
                    esperado: String(c.esperado || '').trim().slice(0, 2000),
                    criterios: (Array.isArray(c.criterios) ? c.criterios : []).map((x: any) => String(x).trim()).filter(Boolean).slice(0, 6),
                    fuente: deJira ? String(c.fuente || 'edición en el panel').replace(/[\r\n]+/g, ' ').slice(0, 120) : String(p.fuente || ''), esperadoAntes: String(p.esperadoJira || '')
                }
            }).filter((c: any) => c.jira && c.esperado)
            if (!casos.length) return responder(res, 400, { error: deJira ? 'Elija al menos un caso de «Casos ya creados en Jira» con resultado esperado (vuelva a «Leer de Jira» si la lista es vieja).' : 'Elija al menos un caso de «Puede haber cambiado» con resultado esperado.' })
            if (casos.length > maximo) return responder(res, 400, { error: 'Se actualizan como máximo 5 casos por vez (o «Todos»).' })
            fs.mkdirSync(GENERAR, { recursive: true })
            const archivo = path.join(GENERAR, `actualizar-${agente.clave}.json`)
            fs.writeFileSync(archivo, JSON.stringify({ por: USUARIO, fecha: new Date().toISOString(), ...(casos.length > 5 ? { todos: true } : {}), casos }, null, 2))
            const e = iniciar(`Actualizar ${casos.length} caso/s en Jira · ${agente.nombre}`, `node scripts/generar-casos.mts --agente ${agente.clave} --actualizar "${archivo}" --confirmar`, {}, 0, agente.nombre)
            return e ? responder(res, 409, { error: e }) : responder(res, 200, resumen())
        }

        if (url.pathname === '/api/generar/quitar-criterios') {
            // Quitar «Criterios del juez» y «Fuente» (con doble confirmación; no PASADO; no agentes excluidos).
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente || !agente.te) return responder(res, 400, { error: 'Elija un agente con Test Execution en Jira.' })
            if (LIMPIAR_EXCLUIDOS.has(agente.clave)) return responder(res, 400, { error: `${agente.nombre} está excluido de esta limpieza.` })
            if (d.confirmar !== true || d.seguro !== true) return responder(res, 400, { error: 'Falta la doble confirmación.' })
            const lista = new Map<string, any>((leerJson(path.join(GENERAR, `jira-${agente.clave}.json`), {}).casos ?? []).map((c: any) => [c.jira, c]))
            const pedidos: string[] = (Array.isArray(d.casos) ? d.casos : []).map((k: any) => String(k))
            const pasados = pedidos.filter(k => /^\s*pasado\s*$/i.test(lista.get(k)?.estado ?? ''))
            if (pasados.length) return responder(res, 400, { error: `${pasados.join(', ')}: en PASADO, no se toca${pasados.length === 1 ? '' : 'n'}.` })
            const casos = pedidos.filter(k => lista.has(k) && (lista.get(k).tieneCriterios || lista.get(k).fuente))
            if (!casos.length) return responder(res, 400, { error: 'Ninguno de esos casos tiene criterios o fuente que quitar (vuelva a «Leer de Jira»).' })
            fs.mkdirSync(GENERAR, { recursive: true })
            const archivo = path.join(GENERAR, `quitar-criterios-${agente.clave}.json`)
            fs.writeFileSync(archivo, JSON.stringify({ por: USUARIO, fecha: new Date().toISOString(), casos: casos.map(jira => ({ jira })) }, null, 2))
            const e = iniciar(`Quitar criterios y fuente de ${casos.length} caso/s en Jira · ${agente.nombre}`, `node scripts/generar-casos.mts --agente ${agente.clave} --quitar-criterios "${archivo}" --confirmar`, {}, 0, agente.nombre)
            return e ? responder(res, 409, { error: e }) : responder(res, 200, resumen())
        }

        if (url.pathname === '/api/generar/leer-jira') {
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente) return responder(res, 400, { error: 'Elija un agente.' })
            if (!agente.te) return responder(res, 400, { error: `${agente.nombre} no tiene Test Execution en Jira.` })
            const e = iniciar(`Leer casos de Jira · ${agente.nombre}`, `node scripts/generar-casos.mts --agente ${agente.clave} --listar-jira`, {}, 0, agente.nombre)
            return e ? responder(res, 409, { error: e }) : responder(res, 200, resumen())
        }

        if (url.pathname === '/api/generar/crear') {
            // Solo llega aquí después de la vista previa y de «Confirmar creación en Jira».
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente) return responder(res, 400, { error: 'Elija un agente.' })
            if (!agente.te) return responder(res, 400, { error: `${agente.nombre} todavía no tiene Test Execution en Jira: no se puede crear. Use «Descargar borrador (Excel)».` })
            const propuesta = leerJson(path.join(GENERAR, `propuesta-${agente.clave}.json`), {})
            const permitidos = new Map<string, any>((propuesta.nuevos ?? []).map((n: any) => [n.codigo, n]))
            const casos = (Array.isArray(d.casos) ? d.casos : []).filter((c: any) => permitidos.has(c?.codigo)).map((c: any) => {
                const p = permitidos.get(c.codigo)
                // Todo se puede editar en el panel. Si se cambió el texto de un caso sugerido por la ficha
                // (pregunta, turnos, resultado esperado o precondición), en Jira queda anotado como editado.
                const listaTurnos = (Array.isArray(c.turnos) ? c.turnos : []).map((x: any) => String(x).trim().slice(0, 400)).filter(Boolean).slice(0, 6)
                const pregunta = listaTurnos.length > 1 ? listaTurnos[0] : String(c.pregunta || '').trim().slice(0, 400)
                const esperado = String(c.esperado || '').trim().slice(0, 2000)
                const precondicion = String(c.precondicion ?? p.precondicion ?? '').trim().slice(0, 300)
                const texto = (x: any, conEsperado: boolean) => [(Array.isArray(x.turnos) && x.turnos.length > 1 ? x.turnos : [x.pregunta]).join(' / '), conEsperado ? x.esperado : '', x.precondicion || '']
                    .map((v: any) => String(v ?? '').replace(/\s+/g, ' ').trim()).join('|')
                const editado = p.origen === 'ficha' && texto({ pregunta, turnos: listaTurnos, esperado, precondicion }, !!p.esperadoDeFicha) !== texto(p, !!p.esperadoDeFicha)
                return {
                    codigo: c.codigo,
                    pregunta,
                    ...(listaTurnos.length > 1 ? { turnos: listaTurnos } : {}),
                    esperado,
                    grupo: String(c.grupo || 'Típico'),
                    categoria: String(c.categoria || p.categoria || ''),
                    criterios: (Array.isArray(c.criterios) ? c.criterios : []).map((x: any) => String(x).trim()).filter(Boolean).slice(0, 6),
                    fuente: String(p.fuente || ''),
                    documento: String(p.documento || ''),
                    origen: String(p.origen || ''),
                    codigoFicha: String(p.codigoFicha || ''),
                    precondicion,
                    grupoFicha: String(p.grupoFicha || ''),
                    ...(p.pendiente ? { pendiente: String(p.pendiente).slice(0, 300) } : {}),
                    // Pantallas del portal: la acción del usuario («Cuando…») y el criterio de la HU.
                    ...(p.portal ? { portal: true, accion: String(c.accion ?? p.accion ?? '').trim().slice(0, 400), criterioHU: String(p.criterioHU || ''), criterioTexto: String(p.criterioTexto || '').slice(0, 400) } : {}),
                    ...(editado ? { editado: true } : {}),
                    critico: !!c.critico
                }
            }).filter((c: any) => c.pregunta && c.esperado)
            if (!casos.length) return responder(res, 400, { error: 'Marque al menos un caso nuevo con pregunta y resultado esperado.' })
            if (d.confirmar !== true) return responder(res, 400, { error: 'Falta la confirmación.' })
            fs.mkdirSync(GENERAR, { recursive: true })
            const archivo = path.join(GENERAR, `crear-${agente.clave}.json`)
            fs.writeFileSync(archivo, JSON.stringify({ documento: propuesta.documento, por: USUARIO, fecha: new Date().toISOString(), casos }, null, 2))
            const e = iniciar(`Crear ${casos.length} caso/s en Jira · ${agente.nombre}`, `node scripts/generar-casos.mts --agente ${agente.clave} --crear "${archivo}" --confirmar`, {}, 0, agente.nombre)
            return e ? responder(res, 409, { error: e }) : responder(res, 200, resumen())
        }

        if (url.pathname === '/api/ejecutar') {
            const env: Record<string, string> = {}
            if ([1, 3, 5].includes(Number(d.repeticiones))) env.REPETICIONES = String(d.repeticiones)
            if (['no', 'caso', 'agente'].includes(d.fuente)) env.JUEZ_FUENTE = d.fuente
            if (['low', 'medium', 'high'].includes(d.razonamiento)) env.JUEZ_RAZONAMIENTO = d.razonamiento
            // Juez elegido en el panel para esta ejecución: auto | claude | groq.
            if (['auto', 'claude', 'groq'].includes(d.juez)) env.JUEZ_PROVEEDOR = d.juez
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente) return responder(res, 400, { error: 'Elija un agente.' })
            const despues: string[] = []
            if (d.excel) {
                const x = comandoExcel(agente.clave)
                if (x.error) return responder(res, 400, { error: x.error })
                despues.push(x.comando!)
            }
            if (d.publicar) {
                if (!(process.env.DASHBOARD_CARPETA || '').trim()) return responder(res, 400, { error: 'Para publicar en el dashboard falta DASHBOARD_CARPETA en .env.local (la carpeta de Google Drive para escritorio).' })
                despues.push('npm run dashboard')
            }
            if (d.jira) despues.push(`npm run jira:evidencia -- --agente ${agente.clave}`)   // solo vista previa: se confirma aparte
            let error = ''
            if (d.modo === 'smoke' && (agente as any).tipo === 'portal') return responder(res, 400, { error: `${agente.nombre} no tiene smoke: use «Todos» o elija casos.` })
            if (d.modo === 'smoke') {
                // Smoke propio (npm run test:smoke:<agente>) o, si no tiene, el smoke automático.
                const lista = casosSmoke(agente.clave)
                if (!lista.casos.length) return responder(res, 400, { error: `${agente.nombre} no tiene casos para armar el smoke: importe primero sus casos de Jira.` })
                const smoke = scripts().includes(`test:smoke:${agente.clave}`) ? `npm run test:smoke:${agente.clave}` : `node scripts/smoke.mts ${agente.clave}`
                error = iniciar(`Smoke · ${agente.nombre}`, smoke, env, lista.casos.length, agente.nombre, despues)
            } else {
                // Casos de Jira y pruebas de estrés (-EST-) van por separado: «Todos» son solo los de Jira.
                const estres = d.modo === 'estres'
                const validos = new Set(casos().filter(c => c.agente === agente.nombre && /-EST-/.test(c.id) === estres).map(c => c.id))
                const ids = (d.modo === 'todos' ? [...validos] : (d.ids ?? []).filter((x: string) => validos.has(x)))
                if (!ids.length) return responder(res, 400, { error: 'Elija al menos un caso.' })
                const patron = ids.map((x: string) => `${x} · `).join('|')
                const bugsRetest = (Array.isArray(d.bugs) ? d.bugs : []).filter((b: any) => /^[A-Z]+-\d+$/.test(String(b))).slice(0, 20)
                const titulo = d.modo === 'todos' ? `Todos los casos · ${agente.nombre}`
                    : estres ? `Pruebas de estrés · ${ids.length === 1 ? ids[0] : `${ids.length} pruebas`} · ${agente.nombre}`
                    : d.modo === 'bugs' ? `Re-test de bugs${bugsRetest.length ? ` ${bugsRetest.join(', ')}` : ''} · ${ids.length} ${ids.length === 1 ? 'caso' : 'casos'} · ${agente.nombre}`
                    : `${ids.length === 1 ? ids[0] : `${ids.length} casos`} · ${agente.nombre}`
                error = iniciar(titulo, `${BASE_PW} --grep "${patron}"`, env, ids.length, agente.nombre, despues)
            }
            return error ? responder(res, 409, { error }) : responder(res, 200, resumen())
        }
        if (url.pathname === '/api/comando') {
            const error = validarComando(d.comando)
            if (error) return responder(res, 400, { error })
            const e = iniciar(`Consola · ${String(d.comando).trim()}`, String(d.comando).trim().replace(/\s+/g, ' '), {}, 0)
            return e ? responder(res, 409, { error: e }) : responder(res, 200, resumen())
        }
        if (url.pathname === '/api/jira-confirmar') {
            // Solo los casos que el usuario marcó en la vista previa (y que la vista previa dio como listos).
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente) return responder(res, 400, { error: 'Elija un agente.' })
            const listos = previaJira.get(agente.clave)
            if (!listos) return responder(res, 400, { error: 'Primero pulse «Vista previa: subir PASADO a Jira» y marque los casos.' })
            const casos = [...new Set<string>((Array.isArray(d.casos) ? d.casos : []).map((c: any) => String(c).toUpperCase()))].filter(c => listos.has(c))
            // Cambio de estado a PASADO: solo si el usuario respondió «Sí» en la pregunta del panel.
            const cambiables = previaEstado.get(agente.clave) ?? new Set<string>()
            const cambiar = d.cambiarEstado === true ? [...new Set<string>((Array.isArray(d.estados) ? d.estados : []).map((c: any) => String(c).toUpperCase()))].filter(c => cambiables.has(c)) : []
            if (!casos.length && !cambiar.length) return responder(res, 400, { error: 'Marque al menos un caso en la tabla.' })
            const titulo = [casos.length ? `Subir evidencia a Jira · ${casos.length} caso/s` : '', cambiar.length ? `pasar ${cambiar.length} a PASADO` : ''].filter(Boolean).join(' y ')
            const e = iniciar(`${titulo} · ${agente.nombre}`, `npm run jira:evidencia -- --agente ${agente.clave} --estados "PASADO,CON ERROR"${casos.length ? ` --casos ${casos.join(',')}` : ''}${cambiar.length ? ` --cambiar-estado ${cambiar.join(',')}` : ''} --confirmar`, {}, 0, agente.nombre)
            if (!e) { previaJira.delete(agente.clave); previaEstado.delete(agente.clave) }
            return e ? responder(res, 409, { error: e }) : responder(res, 200, resumen())
        }
        if (url.pathname === '/api/excel') {
            const agente = agentes().find(a => a.clave === d.agente)
            if (!agente) return responder(res, 400, { error: 'Elija un agente.' })
            const x = comandoExcel(agente.clave)
            if (x.error) return responder(res, 400, { error: x.error })
            const e = iniciar(`Actualizar Excel · ${agente.nombre}`, x.comando!, {}, 0, agente.nombre)
            return e ? responder(res, 409, { error: e }) : responder(res, 200, resumen())
        }
        if (url.pathname === '/api/detener') { detener(); return responder(res, 200, { ok: true }) }
        if (url.pathname === '/api/agentes') {
            const error = await agregarAgente(d)
            console.log(error ? `⚠️  Agregar agente: ${error}` : `✅ Agente agregado: ${d.nombre} (${String(d.prefijo || '').toUpperCase()})`)
            return error ? responder(res, 400, { error }) : responder(res, 200, { ok: true, agentes: agentes() })
        }
        if (url.pathname === '/api/abrir-carpeta') {
            spawn(WIN ? `explorer "${RESULTADOS}"` : `xdg-open "${RESULTADOS}"`, { shell: true, detached: true }).unref()
            return responder(res, 200, { ok: true })
        }
        res.writeHead(404); res.end()
    } catch (err) {
        // Si la respuesta ya empezó, solo se cierra: un error aquí nunca debe tumbar el panel.
        console.log(`⚠️  ${req.method} ${url.pathname}: ${err instanceof Error ? err.message : String(err)}`)
        if (res.headersSent) { try { res.end() } catch { /* ya cerrada */ } }
        else responder(res, 500, { error: err instanceof Error ? err.message : String(err) })
    }
})

// «Redactar bug» con Claude puede tardar varios minutos (reintentos incluidos): no cortar la petición.
servidor.requestTimeout = 15 * 60_000
servidor.on('error', (e: any) => {
    if (e?.code === 'EADDRINUSE') {
        console.log(`\n❌ Ya hay un panel abierto en el puerto ${PUERTO} (quizá el que arranca solo al iniciar Windows).`)
        console.log('   El navegador seguirá mostrando ese panel, no este. Ciérrelo en el Administrador de tareas')
        console.log('   («Node.js JavaScript Runtime») y vuelva a ejecutar npm run panel.\n')
        process.exit(1)
    }
    throw e
})
servidor.listen(PUERTO, '127.0.0.1', () => {
    const direccion = `http://localhost:${PUERTO}`
    console.log(`\n🧪 Panel de ejecución QA listo en ${direccion}  (usuario: ${USUARIO} · versión ${VERSION_PANEL})`)
    console.log('   Deje esta ventana abierta mientras use el panel. Para cerrarlo: Ctrl + C\n')
    // Validación en Jira al abrir el panel (en segundo plano; la página la pide también).
    sincronizarJira().then((r) => { for (const a of r?.avisos ?? []) console.log(`   🔎 ${a}`); if (r?.error) console.log(`   ⚠️  ${r.error}`) })
    revisarClaude().then(() => {
        const j = juezActual()
        console.log(`   ⚖️  Juez: ${j.predeterminado === 'auto' ? `automático → ${j.claude.listo ? `Claude ${j.claude.modelo} (suscripción)` : 'Groq'}` : j.predeterminado === 'claude' ? `Claude ${j.claude.modelo} (suscripción)` : 'Groq'} · ${j.claude.motivo}`)
    })
    if (!process.argv.includes('--sin-abrir')) spawn(WIN ? `start "" "${direccion}"` : `xdg-open ${direccion}`, { shell: true, detached: true, stdio: 'ignore' }).unref()
})
