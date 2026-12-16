// Sección F de la ficha del agente («F · Casos de prueba» / «F · Banco de casos»): la usan el generador de
// casos (scripts/generar-casos.mts) y la FUENTE del juez (scripts/lib/ficha-juez.mts), para que los dos
// lean la ficha igual.

// En algunas fichas (p. ej. NextGen, 2 dic 2026) la columna ID es angosta y el código sale partido en
// dos renglones: «C-» y luego «01». Se juntan en «C-01».
export function unirIdsPartidos(texto: string): string {
    const lineas = texto.split('\n')
    for (let i = 0; i < lineas.length - 1; i++) {
        const l = lineas[i].trim()
        if (!/^(?:[A-Z]{1,5}-)?[A-Z]{1,5}-$/.test(l)) continue
        let j = i + 1
        while (j < lineas.length && !lineas[j].trim()) j++
        const m = lineas[j]?.trim().match(/^(\d{1,3})(?=\s|$)(.*)$/)
        if (!m) continue
        lineas[i] = `${l}${m[1]}${m[2] ? ` ${m[2].trim()}` : ''}`
        lineas.splice(i + 1, j - i)
    }
    return lineas.join('\n')
}

const RX_TITULO_SIGUIENTE = /^[ \t]*[G-J][ \t]*[·.\-–:][ \t]*\S/m
const RX_ID_CASO = /^((?:[A-Z]{1,5}-)?[A-Z]{1,5}-?\d{1,3})(?=[\s|]|$)/
export function seccionF(ficha: string): { inicio: number, fin: number, tramos: [number, number][], texto: string, declarados: number } | null {
    const ini = ficha.search(/^[ \t]*F[ \t]*[·.\-–:][ \t]*(Casos|Banco de casos)/im)
    if (ini < 0) return null
    const g = ficha.slice(ini + 1).search(RX_TITULO_SIGUIENTE)
    let fin = g < 0 ? ficha.length : ini + 1 + g
    const tramos: [number, number][] = [[ini, fin]]
    const declarados = Number(ficha.slice(ini, ini + 500).match(/(\d+)\s+casos/i)?.[1] ?? 0)
    // En el PDF, el título de la sección siguiente («G · Operación y mantenimiento») puede quedar arriba
    // de una página y la tabla de casos seguir debajo de él (NextGen: C-31 a C-38 quedan después de «G ·»).
    // Si después del título se repite el encabezado de la tabla con casos del mismo prefijo, esas filas
    // también son de la sección F.
    const prefijo = casosDeSeccionF(ficha.slice(ini, fin))[0]?.id.replace(/\d+$/, '')
    while (prefijo && fin < ficha.length) {
        const cont = continuacionDeTabla(ficha, fin, prefijo)
        if (!cont) break
        tramos.push(cont)
        const sig = ficha.slice(cont[1] + 1).search(RX_TITULO_SIGUIENTE)
        if (sig < 0 || ficha.slice(cont[1], cont[1] + 1 + sig).trim()) break   // queda texto de G: no sigue
        fin = cont[1] + 1 + sig
    }
    const texto = tramos.map(([a, b]) => ficha.slice(a, b)).join('\n')
    return { inicio: ini, fin: tramos[tramos.length - 1][1], tramos, texto, declarados }
}
// Desde un título (G–J), busca la tabla de casos que continúa: el encabezado «ID Grupo…» debe aparecer
// pocas líneas después del título y la primera fila debe ser un caso con el mismo prefijo (p. ej. «C-»).
// Sigue página por página mientras cada página empiece con una fila de caso.
function continuacionDeTabla(ficha: string, desde: number, prefijo: string): [number, number] | null {
    const cabecera = ficha.slice(desde, desde + 800).search(/^[ \t]*ID\s+Grupo/im)
    if (cabecera < 0) return null
    const inicio = desde + cabecera
    const antes = ficha.slice(desde, inicio).split('\n').filter(l => l.trim())
    if (antes.length > 6) return null
    const sig = ficha.slice(inicio).search(RX_TITULO_SIGUIENTE)
    const tope = sig < 0 ? ficha.length : inicio + sig
    const empiezaConCaso = (trozo: string) => {
        const lineas = trozo.split('\n').map(l => l.trim()).filter(l => l && !/^\[pág\. \d+\]$/.test(l)
            && !/^ID\s+Grupo/i.test(l) && !/^(gente|Respuesta esperada.*|Tema)$/.test(l))
        const l0 = lineas[0] ?? ''
        const id = RX_ID_CASO.exec(l0)?.[1] ?? (/^(?:[A-Z]{1,5}-)?[A-Z]{1,5}-$/.test(l0) && /^\d{1,3}(\s|$)/.test(lineas[1] ?? '') ? l0 + lineas[1].match(/^\d+/)![0] : '')
        return !!id && id.replace(/\d+$/, '') === prefijo
    }
    if (!empiezaConCaso(ficha.slice(inicio, tope))) return null
    let fin = inicio
    const rxPag = /\n\[pág\. \d+\]/g
    rxPag.lastIndex = inicio
    let m: RegExpExecArray | null
    while ((m = rxPag.exec(ficha)) && m.index < tope) {
        fin = m.index
        const otra = ficha.slice(m.index, Math.min(tope, ficha.indexOf('\n[pág.', m.index + 2) >>> 0))
        if (!empiezaConCaso(otra)) return [inicio, fin]
    }
    return [inicio, tope]
}
// Parte la sección F en un bloque por caso: cada línea que empieza con un ID (OP01, C-07, FIN-12)
// abre un bloque. Se quitan pies de página, encabezados de la tabla y marcas [pág. N].
export function casosDeSeccionF(texto: string): { id: string, texto: string }[] {
    const bloques: { id: string, texto: string }[] = []
    const lineas = unirIdsPartidos(texto).split('\n')
    for (const linea of lineas) {
        const l = linea.trim()
        if (!l || /^\[pág\. \d+\]$/.test(l) || /Página \d+ de \d+/i.test(l) || /^Page \d+ of \d+$/i.test(l) || /^ID\s+Grupo/i.test(l)) continue
        // Resto del encabezado de la tabla partido en líneas («gente», «Respuesta esperada Tema»).
        // Distingue mayúsculas: «tema» en minúscula es el final de una respuesta («…detiene el tema»).
        if (/^(gente|Respuesta esperada(\s+Tema)?|Tema)$/.test(l)) continue
        const id = l.match(/^((?:[A-Z]{1,5}-)?[A-Z]{1,5}-?\d{1,3})(?=[\s|]|$)/)?.[1]
        if (id && !/^T-?\d{1,2}$/.test(id) && !/^[A-Z]-?\d$/.test(id)) {
            if (bloques.some(b => b.id === id)) continue   // el ID repetido (encabezado de página) no abre otro bloque
            bloques.push({ id, texto: l })
        } else if (bloques.length) bloques[bloques.length - 1].texto += `\n${l}`
    }
    return bloques
}
