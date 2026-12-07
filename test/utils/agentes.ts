import { URL_AGENTES } from './sesion'

import { AGENTS_CONFIG } from '../../agents.config'

// Los agentes (nombre, id, versión de la ficha y función para el juez) se
// configuran en agents.config.ts, en la raíz del proyecto. Aquí solo se
// exponen con el nombre que usa el resto del código (AGENTES.sas, AGENTES.finanzas, AGENTES.nextgen).
export const AGENTES = AGENTS_CONFIG

export type Agente = typeof AGENTES[keyof typeof AGENTES]

// "session/-" abre una conversación NUEVA: así cada prueba empieza de cero y
// no arrastra lo que se habló en una corrida anterior.
export function urlConversacionNueva(agente: Agente): string {
    if (!agente.id) throw new Error(`Falta el id del agente ${agente.nombre}: ponlo en ${agente.variableEntorno} (.env.local) o en agents.config.ts`)
    const base = URL_AGENTES.replace(/\/r\/agents.*$/, '')
    return `${base}/r/agent/${agente.id}/session/-`
}
