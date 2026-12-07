import { CASOS_SAS } from './casos-sas/casos-sas'
import { CASOS_FINANZAS } from './casos-finanzas/casos-finanzas'
import { CASOS_JIRA } from './casos-jira/casos-jira'
import { CASOS_ESTRES } from './casos-estres/casos-estres'
import { CASOS_SMOKE, ES_SMOKE } from './casos-smoke/casos-smoke'

// Junta los casos de todos los agentes en una sola lista: la prueba
// (test/specs/casos-agentes.spec.ts) y el menú (npm run casos) solo leen esta.
// Para sumar un agente nuevo (ej. Hacienda):
//   1. crear la carpeta casos-hacienda/ con sus categorías y casos,
//   2. crear casos-hacienda/casos-hacienda.ts con la lista CASOS_HACIENDA,
//   3. importarla aquí y agregar ...CASOS_HACIENDA. No hay que tocar la prueba.
// Con SMOKE=1 (npm run test:smoke) la lista es SOLO el set de smoke: así el
// smoke corre separado de la regresión y la regresión nunca incluye el smoke.
export const CASOS_DE_PRUEBA = ES_SMOKE ? CASOS_SMOKE : [
    ...CASOS_SAS,
    ...CASOS_FINANZAS,
    // Casos del Excel con su resultado esperado de Jira (npm run jira)
    ...CASOS_JIRA,
    // Pruebas de estrés de Cree su SAS (Sub Tests GOOG-296 a GOOG-299, npm run estres)
    ...CASOS_ESTRES
]
