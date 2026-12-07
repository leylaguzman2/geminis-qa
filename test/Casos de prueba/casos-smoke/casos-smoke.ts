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
