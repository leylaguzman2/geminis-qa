import { CASOS_SAS } from './casos-sas/casos-sas'
import { CASOS_FINANZAS } from './casos-finanzas/casos-finanzas'
import { CASOS_JIRA } from './casos-jira/casos-jira'
import { CASOS_ESTRES } from './casos-estres/casos-estres'
import { CASOS_SMOKE, ES_SMOKE, SMOKE_AGENTE, elegirSmoke } from './casos-smoke/casos-smoke'
import { AGENTES } from '../utils/agentes'
import { CasoDePrueba } from './tipos'

// Junta los casos de todos los agentes en una sola lista: la prueba
// (test/specs/casos-agentes.spec.ts) y el menú (npm run casos) solo leen esta.
// Para sumar un agente nuevo (ej. Hacienda):
//   1. crear la carpeta casos-hacienda/ con sus categorías y casos,
//   2. crear casos-hacienda/casos-hacienda.ts con la lista CASOS_HACIENDA,
//   3. importarla aquí y agregar ...CASOS_HACIENDA. No hay que tocar la prueba.
// Con SMOKE=1 (npm run test:smoke) la lista es SOLO el set de smoke: así el
// smoke corre separado de la regresión y la regresión nunca incluye el smoke.
// Smoke de un agente sin smoke propio (SMOKE_AGENTE=dui, consumidor, opiniones…): hasta 10 de sus casos
// normales elegidos con elegirSmoke, con el código «SMK-<caso>» (p. ej. SMK-DEF-C-03).
function smokeAutomatico(): CasoDePrueba[] | null {
    const agente = (AGENTES as any)[SMOKE_AGENTE]
    if (!ES_SMOKE || !agente || CASOS_SMOKE.some(c => c.agente === agente)) return null
    const propios = [...CASOS_SAS, ...CASOS_FINANZAS, ...CASOS_JIRA].filter(c => c.agente === agente)
    return elegirSmoke(propios).map(c => ({ ...c, id: `SMK-${c.id}`, categoria: 'SMOKE' as const, refSuite: `Smoke automático · ${c.refSuite}` }))
}
const SMOKE_AUTO = smokeAutomatico()

export const CASOS_DE_PRUEBA = ES_SMOKE ? (SMOKE_AUTO ?? CASOS_SMOKE) : [
    ...CASOS_SAS,
    ...CASOS_FINANZAS,
    // Casos del Excel con su resultado esperado de Jira (npm run jira)
    ...CASOS_JIRA,
    // Pruebas de estrés de Cree su SAS (Sub Tests GOOG-296 a GOOG-299, npm run estres)
    ...CASOS_ESTRES
]
