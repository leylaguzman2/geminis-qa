import fs from 'fs'
import path from 'path'
import { CasoDePrueba } from '../tipos'
import { textoDatosReferencia } from './datos-referencia'
import { FICHA_FINANZAS } from './ficha-finanzas'
import { FICHA_NEXTGEN } from './ficha-nextgen'
import { FICHA_SAS } from './ficha-sas'
import { FichaFuente } from './tipos-fuente'

// FUENTE del juez (Matriz del juez, Anexo B): texto oficial con el que el juez
// comprueba si un dato del agente está respaldado o es una alucinación.
// Sale de las fichas de cada agente (Google Drive), resumidas en ficha-*.ts,
// más los DATOS DE REFERENCIA OFICIALES verificados (datos-referencia.ts).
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

type CasoParaTema = Pick<CasoDePrueba, 'refSuite'> & Partial<Pick<CasoDePrueba, 'refFuente' | 'titulo' | 'esperado' | 'turnos'>>

// Temas del caso, en este orden (se usa el primero que encuentre algo):
//   1. Los T-xx que cita refSuite o refFuente («Ficha E · T-03», «Ficha v0.2, T-04»).
//   2. Los temas del caso que cita («Excel C-30», «Excel QA-FIN-06») según ficha.casos.
//   3. Palabras del mensaje, título o resultado esperado (ficha.palabras).
// Así un caso nuevo de la matriz que no está en la tabla de casos igual recibe su tema
// (antes FIN-C-30 recibía «solo reglas» y el juez no veía la tabla de tasas del BCR).
export function temasDelCaso(caso: CasoParaTema, ficha: FichaFuente): string[] {
    const ref = `${caso.refSuite ?? ''} · ${caso.refFuente ?? ''}`
    const directos = [...ref.matchAll(/T-\d{2}/g)].map(m => m[0]).filter(t => t in ficha.temas)
    if (directos.length) return [...new Set(directos)]
    const codigos = [
        ...[...ref.matchAll(/\bQA-[A-Z]+-\d{2}\b/g)].map(m => m[0]),
        ...[...ref.matchAll(/(?<![A-Z]-)\bC-\d{2}\b/g)].map(m => m[0])
    ]
    const porCaso = [...new Set(codigos.flatMap(c => ficha.casos[c] ?? []))]
    if (porCaso.length) return porCaso
    const texto = [caso.titulo, caso.esperado, ...(caso.turnos ?? []).map(t => t.mensaje)].filter(Boolean).join(' \n ')
    return Object.entries(ficha.palabras ?? {}).filter(([t, re]) => t in ficha.temas && re.test(texto)).map(([t]) => t)
}

// ---------- Páginas oficiales descargadas (npm run fuentes) ----------
// Lista: paginas-oficiales.json. Copias: web/<id>.json (las escribe scripts/fuentes-web.mts).
// Una página entra en la FUENTE si es del agente y no tiene temas, o si comparte un tema con el caso.
const CARPETA_FUENTES = typeof __dirname !== 'undefined' ? __dirname : path.resolve('test/Casos de prueba/fuentes')
const leerJson = (ruta: string) => { try { return JSON.parse(fs.readFileSync(ruta, 'utf8')) } catch { return null } }

export function paginasOficiales(agente: string, temas: string[], todas = false): { texto: string, nombres: string[], avisos: string[] } {
    const lista: any[] = leerJson(path.join(CARPETA_FUENTES, 'paginas-oficiales.json'))?.paginas ?? []
    const bloques: string[] = [], nombres: string[] = [], avisos: string[] = []
    for (const p of lista) {
        if (!(p.agentes ?? []).includes(agente)) continue
        if (!todas && p.temas?.length && !p.temas.some((t: string) => temas.includes(t))) continue
        const copia = leerJson(path.join(CARPETA_FUENTES, 'web', `${p.id}.json`))
        if (!copia?.descargado) continue
        const fecha = String(copia.descargado).slice(0, 10)
        let texto = String(copia.texto ?? '').trim()
        if (copia.imagenes?.length) texto += `\n(En esta página la información principal está publicada como imagen y no se puede leer como texto: ${copia.imagenes.join(', ')}. Sus valores están en la ficha.)`
        // Aviso durante 30 días desde el cambio (tiempo para revisar la tabla y actualizar la ficha).
        if (copia.cambioImagenes && Date.now() - Date.parse(copia.cambioImagenes.fecha) < 30 * 86400_000) avisos.push(`${p.nombre}: la imagen publicada cambió el ${String(copia.cambioImagenes.fecha).slice(0, 10)}; revise si hay datos nuevos para la ficha`)
        bloques.push(`[${p.nombre} · ${p.url} · descargada el ${fecha}]\n${texto}`)
        nombres.push(`${p.nombre} (${fecha})`)
    }
    return { texto: bloques.length ? ['PÁGINAS OFICIALES DESCARGADAS (texto de sitios .gob.sv; cuentan como respaldo igual que la ficha)', ...bloques].join('\n\n') : '', nombres, avisos }
}

export function fuenteDelCaso(caso: CasoParaTema & Pick<CasoDePrueba, 'fuente' | 'agente'>, modo: ModoFuente = MODO_FUENTE): { texto: string, detalle: string } | undefined {
    if (caso.fuente?.trim()) return { texto: caso.fuente.trim(), detalle: 'fuente propia del caso' }
    if (modo === 'no') return undefined
    const ficha = FICHAS.find(f => f.agente === caso.agente.nombre)
    if (!ficha) return undefined
    const temas = modo === 'agente' ? Object.keys(ficha.temas) : temasDelCaso(caso, ficha)
    const referencia = textoDatosReferencia(ficha.agente)
    const paginas = paginasOficiales(ficha.agente, temas, modo === 'agente')
    const bloques = [`${ficha.version}\nREGLAS DEL AGENTE\n${ficha.comun}`, ...temas.map(t => ficha.temas[t]), referencia, paginas.texto].filter(Boolean)
    const detalle = (modo === 'agente'
        ? `${ficha.version} · ficha completa`
        : `${ficha.version} · ${temas.length ? `reglas + ${temas.join(', ')}` : 'solo reglas (el caso no indica tema)'}`)
        + (referencia ? ' + datos de referencia oficiales' : '')
        + (paginas.nombres.length ? ` + páginas oficiales: ${paginas.nombres.join('; ')}` : '')
        + (paginas.avisos.length ? ` · ⚠ ${paginas.avisos.join(' · ')}` : '')
    return { texto: bloques.join('\n\n'), detalle }
}
