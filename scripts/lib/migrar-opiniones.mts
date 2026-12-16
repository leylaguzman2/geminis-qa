// Migración única (16 dic 2026): el agente «Opiniones sobre el portal» tenía la clave interna «compras»
// (se registró primero por error como «Compras públicas») y ahora es «opiniones»; sus casos pasan de
// COMP-C-xx a OPI-C-xx. Renombra los archivos LOCALES de cada computadora que tienen la clave en el nombre
// (no están en git): .panel/generar/*-compras*.json, .panel/jira-evidencia-compras.json, la copia local de
// los casos (casos-jira-compras.json) y de la ficha (ficha-compras.json), la clave de agentes-te.json y
// los códigos COMP-… del historial. Si no hay nada que migrar, no hace nada. Nunca toca Jira.
import fs from 'fs'
import path from 'path'

const transformar = (texto: string) => texto
    .replace(/"agente":\s*"compras"/g, '"agente": "opiniones"')
    .replace(/"clave":\s*"compras"/g, '"clave": "opiniones"')
    .replace(/\bCOMP-(?=[A-Z0-9])/g, 'OPI-')

function leer(archivo: string): any { try { return JSON.parse(fs.readFileSync(archivo, 'utf8')) } catch { return null } }

// Mueve «viejo» a «nuevo» (transformado). Si «nuevo» ya existe, se queda el más reciente según «campoFecha».
function mover(viejo: string, nuevo: string, campoFecha?: string): string | null {
    if (!fs.existsSync(viejo)) return null
    const texto = transformar(fs.readFileSync(viejo, 'utf8'))
    let usar = true
    if (fs.existsSync(nuevo)) {
        if (!campoFecha) usar = false
        else {
            const fv = String(leer(viejo)?.[campoFecha] ?? ''), fn = String(leer(nuevo)?.[campoFecha] ?? '')
            usar = !!fv && fv > fn
        }
    }
    if (usar) fs.writeFileSync(nuevo, texto)
    fs.rmSync(viejo, { force: true })
    return `${path.basename(viejo)} → ${path.basename(nuevo)}${usar ? '' : ' (ya estaba el de opiniones, igual o más reciente: se conservó ese)'}`
}

export function migrarOpiniones(raiz = process.cwd()): string[] {
    const hechos: string[] = []
    try {
        const generar = path.join(raiz, '.panel', 'generar')
        if (fs.existsSync(generar)) for (const f of fs.readdirSync(generar)) {
            if (!/-compras(\.|-)/.test(f)) continue
            const r = mover(path.join(generar, f), path.join(generar, f.replace('-compras', '-opiniones')))
            if (r) hechos.push(r)
        }
        const r1 = mover(path.join(raiz, '.panel', 'jira-evidencia-compras.json'), path.join(raiz, '.panel', 'jira-evidencia-opiniones.json'))
        if (r1) hechos.push(r1)
        const casos = path.join(raiz, 'test', 'Casos de prueba', 'casos-jira')
        const r2 = mover(path.join(casos, 'casos-jira-compras.json'), path.join(casos, 'casos-jira-opiniones.json'), 'importado')
        if (r2) hechos.push(r2)
        const fichas = path.join(raiz, 'test', 'Casos de prueba', 'fuentes', 'fichas')
        const r3 = mover(path.join(fichas, 'ficha-compras.json'), path.join(fichas, 'ficha-opiniones.json'), 'guardada')
        if (r3) hechos.push(r3)
        const te = path.join(raiz, 'agentes-te.json'), datosTe = leer(te)
        if (datosTe?.compras) {
            if (!datosTe.opiniones) datosTe.opiniones = datosTe.compras
            delete datosTe.compras
            fs.writeFileSync(te, JSON.stringify(datosTe, null, 2))
            hechos.push('agentes-te.json: clave «compras» → «opiniones»')
        }
        const hist = path.join(raiz, 'resultados', 'historial.json')
        if (fs.existsSync(hist)) {
            const texto = fs.readFileSync(hist, 'utf8')
            if (/"COMP-[A-Z0-9]/.test(texto)) {
                fs.writeFileSync(hist, texto.replace(/"COMP-(?=[A-Z0-9])/g, '"OPI-'))
                hechos.push('historial.json: casos COMP-… → OPI-…')
            }
        }
    } catch (e: any) {
        hechos.push(`⚠️ No se pudo terminar la migración de «compras» a «opiniones»: ${e?.message ?? e}`)
    }
    if (hechos.length) console.log(`🔁 Opiniones sobre el portal: clave «compras» → «opiniones»\n   ${hechos.join('\n   ')}`)
    return hechos
}
