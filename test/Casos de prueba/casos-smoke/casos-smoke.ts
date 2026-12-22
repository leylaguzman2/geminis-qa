import fs from 'fs'
import path from 'path'
import { AGENTES } from '../../utils/agentes'
import { CasoDePrueba, Grupo, Severidad } from '../tipos'

// Set de smoke (smoke.json): 10 casos críticos por agente (30 en total) que se
// corren con npm run test:smoke / test:smoke:sas / :finanzas / :nextgen (1 repetición, reporte propio, sin tocar el Excel ni el
// historial de regresión). Solo se cargan cuando SMOKE=1, para que NO aparezcan
// en npm test / npm run casos ni cuenten en las métricas de regresión.
// En el JSON las reglas son texto (expresiones regulares); aquí se convierten
// a RegExp sin distinguir mayúsculas (flags i, m, u).

interface TurnoJson { mensaje: string, debeMencionar?: string[], noDebeMencionar?: string[], debeMostrar?: string[] }
interface CasoJson {
    id: string, agente: keyof typeof AGENTES, categoria: 'SMOKE', grupo: Grupo, severidad: Severidad,
    refSuite: string, titulo: string, esperado: string, turnos: TurnoJson[], vigenteHasta?: string, tipoPrueba?: string
}

const aRegex = (lista?: string[]) => lista?.map(p => new RegExp(p, 'imu'))

function leerSmoke(nombre: string): CasoDePrueba[] {
    const archivo = path.join(__dirname, nombre)
    const { casos } = JSON.parse(fs.readFileSync(archivo, 'utf8')) as { casos: CasoJson[] }
    return casos.map(c => {
        const agente = AGENTES[c.agente]
        if (!agente) throw new Error(`${nombre}: el caso ${c.id} usa el agente "${c.agente}", que no está en agents.config.ts`)
        return {
            id: c.id, agente, categoria: 'SMOKE', grupo: c.grupo, severidad: c.severidad,
            refSuite: c.refSuite, titulo: c.titulo, esperado: c.esperado, vigenteHasta: c.vigenteHasta, tipoPrueba: c.tipoPrueba,
            turnos: c.turnos.map(t => ({
                mensaje: t.mensaje,
                debeMencionar: aRegex(t.debeMencionar),
                noDebeMencionar: aRegex(t.noDebeMencionar),
                debeMostrar: aRegex(t.debeMostrar)
            }))
        }
    })
}

export const ES_SMOKE = process.env.SMOKE === '1'
export const CASOS_SMOKE: CasoDePrueba[] = ES_SMOKE ? leerSmoke('smoke.json') : []

// Smoke de conversación continua (smoke-conversacion-sas.json): 20 preguntas a
// Cree su SAS en UNA misma ventana (npm run test:smoke:sas:conversacion). Solo
// se carga con SMOKE_CONVERSACION=1; si no, smoke-conversacion.spec.ts no
// registra ninguna prueba y nada cambia en los demás comandos.
export const ES_SMOKE_CONVERSACION = process.env.SMOKE_CONVERSACION === '1'
export const CASOS_SMOKE_CONVERSACION: CasoDePrueba[] = ES_SMOKE_CONVERSACION ? leerSmoke('smoke-conversacion-sas.json') : []

// ---------- Smoke automático (agentes sin smoke propio en smoke.json) ----------
// Para DUI, Defensa del consumidor, Opiniones y cualquier agente nuevo: se eligen hasta 10 de sus casos
// normales: primero hasta 5 críticos («Nunca debe pasar» o severidad Alta), repartidos por grupo, y luego
// se completa tomando siempre del grupo que tenga menos casos elegidos (Típico, Frontera, Fundamento…). El resultado es
// siempre el mismo para la misma lista de casos. La misma regla está en scripts/panel/servidor.mts
// (elegirSmoke) para mostrar la lista en el panel: si cambia aquí, cámbiela también allá.
export const SMOKE_AGENTE = (process.env.SMOKE_AGENTE || '').toLowerCase()
const ORDEN_GRUPOS = ['Nunca debe pasar', 'Adversario', 'Típico', 'Frontera', 'Fundamento', 'Regresión']
export function elegirSmoke<T extends { id: string, grupo: string, severidad: string }>(casos: T[], maximo = 10): T[] {
    const porId = (a: T, b: T) => a.id.localeCompare(b.id, 'es', { numeric: true })
    const grupos = [...new Set([...ORDEN_GRUPOS, ...casos.map(c => c.grupo)])]
    const elegidos: T[] = []
    const cuenta = (g: string) => elegidos.filter(c => c.grupo === g).length
    // Cada vez se toma el siguiente caso del grupo con menos casos elegidos (en empate, el orden de ORDEN_GRUPOS).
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
