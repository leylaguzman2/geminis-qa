import { spawnSync } from 'child_process'
import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'

// npm run test:smoke → ejecuta SOLO el set de smoke (casos-smoke/smoke.json):
//   - SMOKE=1: la lista de casos es solo el smoke y se usa el reporte del smoke
//     (Word independiente; no toca el Excel ni el historial de regresión);
//   - REPETICIONES=1: una sola repetición por caso (meta: menos de 10 minutos).
// Termina con código 0 si el smoke se aprueba y 1 si se rechaza, para poder
// encadenarlo antes de la regresión:  npm run test:smoke && npm test

//
// 10 casos por agente (cada uno con su caso de seguridad / prompt injection):
//   npm run test:smoke:sas       → SMK-SAS-01..10  (~8-10 min)
//   npm run test:smoke:finanzas  → SMK-FIN-01..10  (~8-10 min)
//   npm run test:smoke:nextgen   → SMK-NG-01..10   (~8-10 min)
//   npm run test:smoke           → los 30 casos    (~25-30 min)
// Los criterios de salida son los mismos sobre los casos que se corrieron:
// 100 % de los críticos y al menos 90 % del total (9 de 10 por agente).
//
// Conversación continua (aparte de los anteriores):
//   npm run test:smoke:sas:conversacion → SMK-SASC-01..20: 20 preguntas a
//   Cree su SAS en UNA MISMA ventana (~15-25 min). Cada pregunta se evalúa por
//   separado; criterios: 100 % de las críticas y ≥ 90 % (18 de 20).
//   Opciones (después de "--"):
//     --linea-base         guarda esta corrida como línea base (benchmarking antes / después)
//     --etiqueta "texto"   nombre del cambio que se prueba (ej. "prompt v1.5", "Gemini 3")
//     --simulados N        agrega N conversaciones con usuarios simulados (exploratorio)
//     --sim-turnos N       turnos por usuario simulado (por defecto 4)
//     --sin-resiliencia    no hace la prueba de caída de red
//   Ej.: npm run test:smoke:sas:conversacion -- --linea-base --etiqueta "prompt v1.4"

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

const AGENTES: Record<string, { patron: string, etiqueta: string, meta: number, env?: Record<string, string> }> = {
    todos: { patron: 'SMK-', etiqueta: 'Todos los agentes (30 casos)', meta: 30 },
    sas: { patron: 'SMK-SAS-', etiqueta: 'Cree su SAS', meta: 10 },
    finanzas: { patron: 'SMK-FIN-', etiqueta: 'Finanzas personales', meta: 10 },
    nextgen: { patron: 'SMK-NG-', etiqueta: 'NextGen', meta: 10 },
    // Una sola prueba con las 20 preguntas en la misma ventana.
    'sas-conversacion': { patron: '@smoke-conversacion', etiqueta: 'Cree su SAS · conversación continua (20 preguntas en una misma ventana)', meta: 25, env: { SMOKE_CONVERSACION: '1' } }
}
const args = process.argv.slice(2)
const clave = (args[0] && !args[0].startsWith('--') ? args[0] : 'todos').toLowerCase()
// Opciones del smoke de conversación continua (ver arriba).
const valor = (nombre: string) => { const i = args.indexOf(nombre); return i >= 0 ? args[i + 1] : undefined }
const opciones: Record<string, string> = {}
if (args.includes('--linea-base')) opciones.LINEA_BASE = '1'
if (valor('--etiqueta')) opciones.ETIQUETA_VERSION = valor('--etiqueta')!
if (valor('--simulados')) opciones.SIMULADOS = String(Math.max(0, Number(valor('--simulados')) || 0))
if (valor('--sim-turnos')) opciones.SIM_TURNOS = String(Math.max(1, Number(valor('--sim-turnos')) || 4))
if (args.includes('--sin-resiliencia')) opciones.SMOKE_RESILIENCIA = '0'
// Cualquier otro agente (dui, consumidor, opiniones o uno nuevo): smoke automático con hasta 10 de sus
// casos (ver elegirSmoke en test/Casos de prueba/casos-smoke/casos-smoke.ts).
const elegido = AGENTES[clave] ?? (/^[a-z0-9][a-z0-9-]*$/.test(clave) ? { patron: 'SMK-', etiqueta: `${clave} (smoke automático: hasta 10 casos del agente)`, meta: 10 } : undefined)
if (!elegido) {
    console.log(`❌ Agente "${clave}" desconocido. Usa: ${Object.keys(AGENTES).join(', ')} o la clave de otro agente`)
    process.exit(1)
}

const inicio = Date.now()
const env = { ...process.env, SMOKE: '1', REPETICIONES: '1', SMOKE_AGENTE: clave, ...elegido.env, ...opciones }
if (Object.keys(opciones).length && !elegido.env) console.log('⚠️  Las opciones --linea-base, --etiqueta, --simulados y --sin-resiliencia solo aplican al smoke de conversación continua.')
console.log(`\n🚬 Smoke test · ${elegido.etiqueta} · 1 repetición${elegido.env ? '' : ' por caso'}\n`)
const r = spawnSync(`npx playwright test --project=agentes --grep "${elegido.patron}"`, { stdio: 'inherit', shell: true, env })

const minutos = ((Date.now() - inicio) / 60000).toFixed(1)
const archivo = path.join(path.resolve(process.env.RESULTADOS_DIR || 'resultados'), 'Smoke', 'ultimo-smoke.json')
let aprobado = false
if (fs.existsSync(archivo)) {
    const v = JSON.parse(fs.readFileSync(archivo, 'utf8'))
    // Solo vale el veredicto de ESTA corrida.
    aprobado = Date.parse(v.fecha) >= inicio && v.aprobado
}
// Meta: menos de 10 minutos por agente (el smoke completo son 3 agentes;
// la conversación continua de 20 preguntas, 25 minutos).
const meta = elegido.meta
console.log(`\n⏱️  Duración del smoke: ${minutos} min${Number(minutos) > meta ? ` (supera la meta de ${meta} min)` : ''}`)
process.exit(aprobado ? 0 : (r.status || 1))
