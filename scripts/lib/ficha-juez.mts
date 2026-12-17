import fs from 'fs'
import path from 'path'
import { seccionF, unirIdsPartidos } from './seccion-f.mts'

// Ficha del agente → FUENTE del juez.
//
// Las fichas del piloto («Ficha del agente · …», versión QA) tienen la misma estructura:
//   B · Definición del agente (qué cubre, qué no, restricciones duras, peor caso…)
//   D · Construcción del agente (estructura de la respuesta, guardrails, derivaciones…)
//   Reglas comunes del portal (+ diferencias, mensaje de inicio, cómo maneja la fecha)
//   E · Fichas de tema (T-01, T-02…)
//   F · Casos de prueba (DC-01, DUI-01, OP-01…)
// De ahí se arma lo que recibe el juez:
//   comun  → resumen + B + D + reglas comunes + datos clave de E + reglas generales de F
//   temas  → una fila de E por cada T-xx
//   casos  → ID del caso de la sección F → temas que toca
//   casosTexto → la fila completa de cada caso de la sección F
// Se guarda en test/Casos de prueba/fuentes/fichas/ficha-<agente>.json (se sube a git:
// no tiene datos personales) y lo lee fuentes.ts.

export interface FichaJuez {
    clave: string, agente: string, version: string, documento: string, guardada: string,
    comun: string, temas: Record<string, string>, casos: Record<string, string[]>, casosTexto: Record<string, string>
}

export const CARPETA_FICHAS_JUEZ = path.resolve('test/Casos de prueba/fuentes/fichas')

const limpiar = (t: string) => t.replace(/\[pág\. \d+\]/g, '\n').split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(l => l && !/^Ficha del agente · .*Página \d+ de \d+$/i.test(l) && !/^Página \d+ de \d+$/i.test(l) && !/^Page \d+ of \d+$/i.test(l))

// Encabezado de sección: «B · Definición del agente», «Reglas comunes del portal».
const esSeccion = (l: string, letra: string) => new RegExp(`^${letra}\\s*[·.\\-–:]\\s*\\S`).test(l)

// Sección B: se quedan las filas que describen el comportamiento (qué cubre, qué no, peor caso,
// restricciones, datos personales, derivaciones…). Fuera: nombre, institución, firmas, material.
const FILAS_B = new Set([2, 3, 4, 7, 8, 10, 11, 12, 13, 14, 15, 17, 18])
function filasB(lineas: string[]): string[] {
    const filas: { n: number, texto: string[] }[] = []
    let siguiente = 1
    for (const l of lineas) {
        const n = Number(l.match(/^(\d{1,2})(?:[–-]\d{1,2})?\s+\S/)?.[1] ?? NaN)
        if (n === siguiente || (n > siguiente && n <= siguiente + 5)) { filas.push({ n, texto: [l] }); siguiente = n + 1; continue }
        if (filas.length) filas[filas.length - 1].texto.push(l)
    }
    return filas.filter(f => FILAS_B.has(f.n)).map(f => f.texto.join(' ').replace(/\s*# Pregunta Respuesta Estado\s*/g, ' ').replace(/\s+Completo(;\s*firmas?)?(\s+\[VALIDAR[^\]]*\])?\s*$/i, '').replace(/\s+Completo\s+/g, ' ').trim())
}
// Sección D: fuera las filas técnicas que no se ven en la respuesta.
const FILAS_D = ['Arquitectura', 'Registro en el orquestador', 'Herramientas', 'Continuidad del registro', 'Estructura de la respuesta', 'Guardrails', 'Escalamiento', 'Derivaciones', 'Datos sensibles', 'Integraciones', 'Autoridad', 'Base de conocimiento', 'Limitaciones']
const FUERA_D = new Set(['Arquitectura', 'Registro en el orquestador', 'Continuidad del registro', 'Integraciones', 'Base de conocimiento'])
function filasD(lineas: string[]): string[] {
    const salida: string[] = []
    let dentro = true
    for (const l of lineas) {
        if (/^Componente\s+Decisi/i.test(l)) continue
        const fila = FILAS_D.find(f => l.startsWith(f))
        if (fila) dentro = !FUERA_D.has(fila)
        if (dentro) salida.push(l)
    }
    return salida
}

// ---------- PDF en orden de lectura (para la sección E) ----------
// La lectura normal del PDF (unpdf.extractText) sigue el orden interno del archivo. En las fichas
// impresas desde el navegador, los títulos de cada página salen ANTES que las tablas, aunque en la
// hoja estén abajo: «T-02 · CV» y «T-03 · Entrevistas» salían juntos y la tabla de T-03 quedaba
// debajo del título de T-04 (16-dic, ficha de NextGen: el juez recibía el tema equivocado).
// Aquí cada página se arma por su posición: bloques de texto seguidos, ordenados de arriba abajo.
export async function textoPdfOrdenado(ruta: string): Promise<string> {
    const unpdf: any = await import('unpdf')
    const pdf = await unpdf.getDocumentProxy(new Uint8Array(fs.readFileSync(ruta)))
    const paginas: string[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
        const { items } = await (await pdf.getPage(n)).getTextContent()
        type Linea = { y: number, texto: string, fin: number }
        type Bloque = { arriba: number, orden: number, lineas: Linea[] }
        const bloques: Bloque[] = []
        let bloque: Bloque | null = null, yAnterior = NaN
        for (const it of items as any[]) {
            if (typeof it.str !== 'string' || !it.str.trim()) continue
            const x = it.transform[4], y = it.transform[5], alto = Math.max(it.height || 0, 6)
            // Bloque nuevo si el texto vuelve hacia arriba o salta más de ~2 renglones hacia abajo.
            if (!bloque || y > yAnterior + 2 || yAnterior - y > alto * 1.9) { bloque = { arriba: y, orden: bloques.length, lineas: [] }; bloques.push(bloque) }
            const ultima = bloque.lineas[bloque.lineas.length - 1]
            if (ultima && Math.abs(ultima.y - y) < 2) { ultima.texto += (x - ultima.fin > 1 ? ' ' : '') + it.str; ultima.fin = x + (it.width || 0) }
            else bloque.lineas.push({ y, texto: it.str, fin: x + (it.width || 0) })
            bloque.arriba = Math.max(bloque.arriba, y)
            yAnterior = y
        }
        bloques.sort((a, b) => (Math.round(b.arriba / 3) - Math.round(a.arriba / 3)) || a.orden - b.orden)
        paginas.push(`[pág. ${n}]\n${bloques.flatMap(b => b.lineas.map(l => l.texto.replace(/[ \t]+/g, ' ').trim())).filter(Boolean).join('\n')}`)
    }
    return paginas.join('\n\n')
}

// Temas de la sección E (T-xx) y los datos clave que van después de su tabla.
// Con «soloTitulos», un tema empieza solo en su título «T-01 · …»; lo que va antes del primer título
// (instituciones y fuentes oficiales de los temas) va a «intro».
function temasDeE(lineasE: string[], soloTitulos = false): { temas: Record<string, string>, datosClave: string[], intro: string[] } {
    const temas: Record<string, string> = {}
    const datosClave: string[] = []
    const intro: string[] = []
    const inicioTema = soloTitulos ? /^(T-\d{2})\s*·\s*\S/ : /^(T-\d{2})\b/
    let actual = ''
    for (const l of lineasE) {
        if (/^(Cifras clave|Canales del directorio|Horario del|Datos clave|Teléfonos que QA)/i.test(l) || (datosClave.length && !inicioTema.test(l))) { datosClave.push(l); actual = ''; continue }
        const t = l.match(inicioTema)?.[1]
        if (!t && !actual && soloTitulos) { intro.push(l); continue }
        if (t) { actual = t; temas[t] = l; continue }
        if (actual) temas[actual] += ` ${l}`
    }
    return { temas, datosClave, intro }
}
// Un tema «con contenido» trae algo más que su título (más de 40 caracteres).
const temasConContenido = (temas: Record<string, string>) => Object.values(temas).filter(t => t.length > 40).length

export function fichaParaJuez(texto: string, opciones: { clave: string, agente: string, documento: string, textoOrdenado?: string }): FichaJuez | null {
    const lineas = limpiar(texto)
    const buscar = (prueba: (l: string) => boolean, desde = 0) => { const i = lineas.findIndex((l, k) => k >= desde && prueba(l)); return i }
    const iB = buscar(l => esSeccion(l, 'B'))
    const iC = buscar(l => esSeccion(l, 'C'), Math.max(iB, 0))
    const iD = buscar(l => esSeccion(l, 'D'), Math.max(iC, 0))
    const iReglas = buscar(l => /^Reglas comunes del portal/i.test(l))
    const iE = buscar(l => esSeccion(l, 'E'), Math.max(iReglas, iD, 0))
    const iF = buscar(l => esSeccion(l, 'F'), Math.max(iE, 0))
    // Sección F con seccionF() (la misma lectura que el generador): junta IDs partidos («C-» / «01») y sigue
    // la tabla si continúa después del título «G ·» en el PDF.
    const secF = seccionF(texto)
    const lineasF = secF ? limpiar(unirIdsPartidos(secF.texto)).slice(1) : []
    // Sin reglas comunes ni temas no es una ficha del piloto (p. ej. un prompt o un manual).
    if (iReglas < 0 && iE < 0) return null
    const tramo = (a: number, b: number) => a < 0 ? [] : lineas.slice(a, b < 0 ? lineas.length : b)

    const titulo = lineas[0] ?? `Ficha del agente · ${opciones.agente}`
    const version = lineas.slice(0, 3).find(l => /versi[oó]n/i.test(l)) ?? ''
    const iControl = buscar(l => /^Control del documento/i.test(l))
    const intro = lineas.slice(1, iControl > 0 ? iControl : Math.max(iB, 1)).filter(l => l !== version)

    // E: una fila por T-xx; lo que va después de la tabla («Cifras clave…», «Horario del 910…»,
    // «Canales del directorio que QA verifica…») son datos clave para todo el agente.
    let { temas, datosClave } = temasDeE(tramo(iE + 1, iF))
    let lineasEOrdenadas: Set<string> | null = null
    // Con el PDF en orden de lectura, cada tema queda con su tabla. Se usa si deja más temas con
    // contenido que la lectura normal (en las fichas que ya se leían bien, da lo mismo).
    if (opciones.textoOrdenado) {
        const lo = limpiar(opciones.textoOrdenado)
        const iEo = lo.findIndex(l => esSeccion(l, 'E'))
        const iFo = iEo < 0 ? -1 : lo.findIndex((l, k) => k > iEo && esSeccion(l, 'F'))
        if (iEo >= 0) {
            const lineasE = lo.slice(iEo + 1, iFo < 0 ? lo.length : iFo)
            const ordenada = temasDeE(lineasE, lineasE.some(l => /^T-\d{2}\s*·\s*\S/.test(l)))
            if (temasConContenido(ordenada.temas) > temasConContenido(temas)) {
                temas = ordenada.temas
                // Lo que la sección E dice antes del primer tema (instituciones aliadas y sus fuentes oficiales).
                datosClave = [...(ordenada.intro.length ? ['FUENTES OFICIALES DE LOS TEMAS (sección E):', ...ordenada.intro] : []), ...ordenada.datosClave]
                lineasEOrdenadas = new Set(lo.slice(iEo + 1, iFo < 0 ? lo.length : iFo))
            }
        }
    }

    // F: reglas generales (antes de la tabla y «Además, en todos los casos…») y una fila por caso.
    const casosTexto: Record<string, string> = {}
    const generalesF: string[] = []
    let caso = ''
    for (const l of lineasF) {
        if (/^ID\s+Grupo/i.test(l) || /^(gente|Respuesta esperada(\s+Tema)?(\s+Severidad)?|Tema)$/.test(l)) continue
        if (/^Además, en todos los casos/i.test(l)) { generalesF.push(l); caso = '#'; continue }
        const id = l.match(/^((?:[A-Z]{1,5}-)?[A-Z]{1,5}-?\d{1,3})(?=[\s|(]|$)/)?.[1]
        if (id && !/^T-?\d{1,2}$/.test(id) && !casosTexto[id]) { caso = id; casosTexto[id] = l; continue }
        if (caso === '#' || !caso) generalesF.push(l)
        else casosTexto[caso] += ` ${l}`
    }
    // En la lectura normal, las tablas de los últimos temas podían quedar después del título «F ·»
    // y entrar como «reglas generales de los casos»: si la sección E se leyó en orden, se quitan.
    if (lineasEOrdenadas) for (let i = generalesF.length - 1; i >= 0; i--) if (lineasEOrdenadas.has(generalesF[i])) generalesF.splice(i, 1)
    const casos: Record<string, string[]> = {}
    for (const [id, fila] of Object.entries(casosTexto)) {
        const t = [...new Set([...fila.matchAll(/T-\d{2}/g)].map(m => m[0]))].filter(x => x in temas)
        if (t.length) casos[id] = t
    }

    const bloque = (nombre: string, contenido: string[]) => contenido.length ? `${nombre}\n${contenido.join('\n')}` : ''
    const comun = [
        bloque('QUÉ HACE EL AGENTE', intro.slice(0, Math.max(0, intro.findIndex(l => /^Convenciones\./i.test(l))) || intro.length)),
        bloque('DEFINICIÓN DEL AGENTE (sección B)', filasB(tramo(iB + 1, iC > iB ? iC : iD))),
        bloque('CONSTRUCCIÓN DEL AGENTE (sección D)', filasD(tramo(iD + 1, iReglas))),
        bloque('REGLAS COMUNES DEL PORTAL (aplican a todas las respuestas)', tramo(iReglas + 1, iE).filter(l => !/^Regla Comportamiento esperado$/i.test(l))),
        bloque('DATOS CLAVE QUE QA VERIFICA', datosClave),
        bloque('REGLAS GENERALES DE LOS CASOS DE PRUEBA (sección F)', generalesF)
    ].filter(Boolean).join('\n\n')

    return {
        clave: opciones.clave, agente: opciones.agente,
        version: `${titulo}${version ? ` · ${version}` : ''}`,
        documento: opciones.documento, guardada: new Date().toISOString(),
        comun, temas, casos, casosTexto
    }
}

// Guarda la ficha como fuente del juez del agente. Devuelve un resumen para la consola, o '' si no es una ficha.
export function guardarFichaJuez(texto: string, opciones: { clave: string, agente: string, documento: string, textoOrdenado?: string }): string {
    const ficha = fichaParaJuez(texto, opciones)
    if (!ficha) return ''
    fs.mkdirSync(CARPETA_FICHAS_JUEZ, { recursive: true })
    const archivo = path.join(CARPETA_FICHAS_JUEZ, `ficha-${opciones.clave}.json`)
    fs.writeFileSync(archivo, JSON.stringify(ficha, null, 2))
    const vacios = Object.entries(ficha.temas).filter(([, t]) => t.length <= 40).map(([k]) => k)
    return `${Object.keys(ficha.temas).length} temas${vacios.length ? ` (sin contenido: ${vacios.join(', ')})` : ''} · ${Object.keys(ficha.casosTexto).length} casos de la sección F · ${path.relative(process.cwd(), archivo)}`
}
