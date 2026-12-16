import fs from 'fs'
import path from 'path'
import { AGENTES } from '../../utils/agentes'
import { CasoDePrueba, Grupo, Severidad } from '../tipos'

// Casos importados del Excel + Jira con: npm run jira -- --agente sas --excel "..."
// y los cargados desde la plantilla Excel en el panel («Generar casos» › «Desde mi Excel»).
// El script deja un JSON por agente en esta carpeta (casos-jira-<agente>.json) y
// aquí se convierten en casos normales del proyecto: los ve el menú, los
// califica el juez con el "Resultado esperado" del Sub Test y se documentan en
// Word/PDF. La clave de Jira queda en refSuite ("Jira GOOG-204 · Excel C-01"),
// que es lo que usa npm run excel para escribir el resultado en su fila.
// Si todavía no se importó nada, la lista queda vacía y no pasa nada.

interface CasoImportado {
    id: string, agente: keyof typeof AGENTES, jira: string, codigoExcel: string,
    grupo: Grupo, severidad: Severidad, titulo: string, mensaje: string,
    esperado: string, precondicion: string, estadoCaso: string, fuente: string,
    criterios?: string[]   // casos creados desde un documento (npm run generar) o un Excel propio
    origen?: string        // 'excel' si se cargó desde la plantilla en el panel
    turnos?: string[]      // conversación (Memoria y contexto): mensajes del usuario en orden
    tipoPrueba?: string    // categoría de «Generar casos» (Razonamiento, Prueba de clarificación…)
}

function leerImportados(): CasoImportado[] {
    if (!fs.existsSync(__dirname)) return []
    const todos = fs.readdirSync(__dirname)
        .filter(f => /^casos-jira-.+\.json$/.test(f))
        .flatMap(f => {
            // Un archivo dañado no deja sin casos a los demás agentes.
            try { return (JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8')).casos ?? []) as CasoImportado[] }
            catch { console.warn(`⚠️  ${f} no se pudo leer: sus casos no aparecen.`); return [] }
        })
    // Un id repetido (p. ej. NG-C-01 del Test Execution viejo y NG-C-01 del nuevo) hacía que Playwright
    // rechazara la lista completa y el panel mostrara 0 casos en TODOS los agentes. Se queda el último
    // (el más reciente: los casos nuevos se agregan al final del archivo).
    const porId = new Map<string, CasoImportado>()
    for (const c of todos) if (c?.id) { porId.delete(c.id); porId.set(c.id, c) }
    return [...porId.values()]
}

export const CASOS_JIRA: CasoDePrueba[] = leerImportados()
    .filter(c => AGENTES[c.agente])
    .map(c => ({
        id: c.id,
        agente: AGENTES[c.agente],
        // Los cargados desde un Excel propio que todavía no están en Jira no llevan Sub Test.
        categoria: c.jira ? 'Casos de Jira (Excel)' : 'Casos del Excel (sin Jira)',
        grupo: c.grupo,
        severidad: c.severidad,
        refSuite: `${c.jira ? `Jira ${c.jira} · ` : ''}Excel ${c.codigoExcel}${c.estadoCaso ? ` · ${c.estadoCaso}` : ''}`,
        titulo: c.titulo,
        // Sin rúbrica no hay juez útil: se avisa en lugar de inventar una.
        esperado: c.esperado || 'Sin resultado esperado en Jira: revisar el Sub Test antes de ejecutar este caso.',
        ...(c.criterios?.length ? { criterios: c.criterios } : {}),
        // Columna «fuente» del Excel/Jira: con ella el juez sabe qué tema de la ficha usar (T-xx).
        ...(c.fuente?.trim() ? { refFuente: c.fuente.trim() } : {}),
        ...(c.tipoPrueba ? { tipoPrueba: c.tipoPrueba } : {}),
        // Un caso de varios turnos se envía en la misma conversación y el juez califica todas las respuestas.
        turnos: (c.turnos?.length ? c.turnos : [c.mensaje]).map(mensaje => ({ mensaje }))
    }))
