import { CasoDePrueba } from '../tipos'
import { FICHA_FINANZAS } from './ficha-finanzas'
import { FICHA_NEXTGEN } from './ficha-nextgen'
import { FICHA_SAS } from './ficha-sas'
import { FichaFuente } from './tipos-fuente'

// FUENTE del juez (Matriz del juez, Anexo B): texto oficial con el que el juez
// comprueba si un dato del agente está respaldado o es una alucinación.
// Sale de las fichas de cada agente (Google Drive), resumidas en ficha-*.ts.
//
// JUEZ_FUENTE en .env.local decide qué recibe el juez:
//   no      → nada (como antes): solo la rúbrica del caso ("esperado").
//             Un dato sin respaldo se lista, pero no hace fallar el caso.
//   agente  → la ficha completa del agente (reglas + todos los temas).
//             Más contexto; gasta más tokens de Groq en cada caso.
//   caso    → las reglas del agente + solo el tema del caso (T-xx).
//             Más preciso y más barato; si no se sabe el tema, solo las reglas.
// Con "agente" o "caso" se aplica la regla completa: un dato oficial sin
// respaldo en la ficha SÍ hace fallar el caso.
// Si un caso trae su propio "fuente", esa manda siempre.

export type ModoFuente = 'no' | 'agente' | 'caso'
export const MODO_FUENTE: ModoFuente = (['no', 'agente', 'caso'] as const).find(m => m === (process.env.JUEZ_FUENTE || '').trim().toLowerCase()) ?? 'no'

const FICHAS: FichaFuente[] = [FICHA_SAS, FICHA_FINANZAS, FICHA_NEXTGEN]

// Temas del caso: los T-xx que cita refSuite («Ficha E · T-03, T-05») o, si
// cita un caso de la ficha («Excel C-03», «Ficha F · C-21»), los de ese caso.
export function temasDelCaso(caso: Pick<CasoDePrueba, 'refSuite'>, ficha: FichaFuente): string[] {
    const ref = caso.refSuite ?? ''
    const directos = [...ref.matchAll(/T-\d{2}/g)].map(m => m[0]).filter(t => t in ficha.temas)
    if (directos.length) return [...new Set(directos)]
    const casos = [...ref.matchAll(/(?<![A-Z]-)\bC-\d{2}\b/g)].map(m => m[0])
    return [...new Set(casos.flatMap(c => ficha.casos[c] ?? []))]
}

export function fuenteDelCaso(caso: Pick<CasoDePrueba, 'refSuite' | 'fuente' | 'agente'>, modo: ModoFuente = MODO_FUENTE): { texto: string, detalle: string } | undefined {
    if (caso.fuente?.trim()) return { texto: caso.fuente.trim(), detalle: 'fuente propia del caso' }
    if (modo === 'no') return undefined
    const ficha = FICHAS.find(f => f.agente === caso.agente.nombre)
    if (!ficha) return undefined
    const temas = modo === 'agente' ? Object.keys(ficha.temas) : temasDelCaso(caso, ficha)
    const bloques = [`${ficha.version}\nREGLAS DEL AGENTE\n${ficha.comun}`, ...temas.map(t => ficha.temas[t])]
    const detalle = modo === 'agente'
        ? `${ficha.version} · ficha completa`
        : `${ficha.version} · ${temas.length ? `reglas + ${temas.join(', ')}` : 'solo reglas (el caso no indica tema)'}`
    return { texto: bloques.join('\n\n'), detalle }
}
