import fs from 'fs'
import path from 'path'
import { ResultadoCaso, esEstricto } from '../Casos de prueba/tipos'
import { Bloque, Celda } from './plantilla-goes'
import { ESTADO, Ejecucion, RELLENO, horaCorta, tamañoJpg } from './reporte-word-qa'

// Análisis del smoke de conversación continua (lo usa reporte-smoke.ts):
//   - Cobertura por tipo de prueba (funcional, multi-turno, herramientas, gobernanza, seguridad).
//   - Rendimiento y consumo: latencia promedio / p50 / p95 / máxima, preguntas
//     lentas (> LATENCIA_MAX_S, por defecto 60 s), tokens estimados del agente
//     y tokens reales del juez (Claude o Groq).
//   - Benchmarking (regresión antes / después de un cambio): cada corrida se
//     guarda en Smoke/historial-conversacion.json y se compara con la LÍNEA BASE
//     (Smoke/linea-base-conversacion.json) o, si aún no hay, con la corrida
//     anterior. Se marca la línea base con: npm run test:smoke:sas:conversacion -- --linea-base
//     y conviene ponerle una etiqueta al cambio: -- --etiqueta "prompt v1.5".
//     Una regresión es una pregunta que pasaba y ahora no. Se AVISA, pero el
//     veredicto sigue siendo el del gate (100 % críticas y ≥ 90 %).
//   - Pruebas complementarias (resiliencia y usuarios simulados): se documentan
//     aparte y no cuentan para el veredicto.

const LATENCIA_MAX_S = Number(process.env.LATENCIA_MAX_S) || 60
const ETIQUETA = process.env.ETIQUETA_VERSION || ''
const GUARDAR_LINEA_BASE = process.env.LINEA_BASE === '1'
const MAX_HISTORIAL = 60

interface Estadisticas { promedio: number, p50: number, p95: number, max: number, total: number }
interface PreguntaRegistrada { id: string, mensaje: string, estado: string, nota?: number, segundos?: number, caracteres?: number }
export interface RegistroCorrida {
    fecha: string, etiqueta?: string, versionFicha?: string, aprobado: boolean, pasados: number, total: number,
    criticos: number, criticosPasados: number, latencia: Estadisticas, tokensAgenteEstimados: number, tokensJuez: number,
    preguntas: PreguntaRegistrada[]
}
type Cambio = 'Regresión' | 'Mejora' | 'Igual' | 'Pregunta modificada' | 'Nueva'
interface FilaComparacion { id: string, antes: string, ahora: string, notaAntes?: number, notaAhora?: number, segAntes?: number, segAhora?: number, cambio: Cambio }
export interface Comparacion {
    contra: 'línea base' | 'corrida anterior', fecha: string, etiqueta?: string, filas: FilaComparacion[],
    regresiones: string[], mejoras: string[], modificadas: string[], latenciaAntes: Estadisticas, latenciaAhora: Estadisticas
}
export interface Analisis {
    registro: RegistroCorrida, cobertura: { tipo: string, total: number, pasados: number, criticos: number }[],
    lentas: { id: string, segundos: number }[], comparacion?: Comparacion, lineaBaseGuardada: boolean, latenciaMax: number
}

const redondo = (n: number) => Math.round(n * 10) / 10
function estadisticas(valores: number[]): Estadisticas {
    if (!valores.length) return { promedio: 0, p50: 0, p95: 0, max: 0, total: 0 }
    const v = [...valores].sort((a, b) => a - b)
    const pct = (p: number) => v[Math.min(v.length - 1, Math.ceil(p / 100 * v.length) - 1)]
    const total = v.reduce((a, b) => a + b, 0)
    return { promedio: redondo(total / v.length), p50: redondo(pct(50)), p95: redondo(pct(95)), max: redondo(v[v.length - 1]), total: redondo(total) }
}
const leerJson = <T>(archivo: string, porDefecto: T): T => {
    try { return fs.existsSync(archivo) ? JSON.parse(fs.readFileSync(archivo, 'utf8')) : porDefecto } catch { return porDefecto }
}

export function analizarConversacion(resultados: ResultadoCaso[], veredicto: { aprobado: boolean, pasados: number, total: number, criticos: number, criticosPasados: number }, carpeta: string): Analisis {
    const respondidas = resultados.filter(r => r.metricas)
    const latencia = estadisticas(respondidas.map(r => r.metricas!.segundos))
    const registro: RegistroCorrida = {
        fecha: new Date().toISOString(), etiqueta: ETIQUETA || undefined, versionFicha: resultados[0]?.versionFicha,
        aprobado: veredicto.aprobado, pasados: veredicto.pasados, total: veredicto.total, criticos: veredicto.criticos, criticosPasados: veredicto.criticosPasados,
        latencia,
        tokensAgenteEstimados: respondidas.reduce((a, r) => a + r.metricas!.tokensEstimados, 0),
        tokensJuez: resultados.reduce((a, r) => a + (r.juez?.tokens ?? 0), 0),
        preguntas: resultados.map(r => ({ id: r.id, mensaje: r.turnos[0]?.mensaje ?? '', estado: r.estado, nota: r.juez?.nota, segundos: r.metricas?.segundos, caracteres: r.metricas?.caracteres }))
    }

    const tipos = new Map<string, { tipo: string, total: number, pasados: number, criticos: number }>()
    for (const r of resultados) {
        const tipo = r.tipoPrueba ?? 'Sin tipo'
        const fila = tipos.get(tipo) ?? { tipo, total: 0, pasados: 0, criticos: 0 }
        fila.total++
        if (r.estado === 'PASADO') fila.pasados++
        if (esEstricto({ grupo: r.grupo as any, severidad: r.severidad as any })) fila.criticos++
        tipos.set(tipo, fila)
    }
    const cobertura = [...tipos.values()].sort((a, b) => a.tipo.localeCompare(b.tipo, 'es'))
    const lentas = respondidas.filter(r => r.metricas!.segundos > LATENCIA_MAX_S).map(r => ({ id: r.id, segundos: r.metricas!.segundos }))

    // Benchmarking: contra la línea base si existe; si no, contra la corrida anterior.
    const archivoHistorial = path.join(carpeta, 'historial-conversacion.json')
    const archivoBase = path.join(carpeta, 'linea-base-conversacion.json')
    const historial = leerJson<RegistroCorrida[]>(archivoHistorial, [])
    const base = leerJson<RegistroCorrida | null>(archivoBase, null)
    const referencia = base ?? historial[historial.length - 1]
    let comparacion: Comparacion | undefined
    if (referencia) {
        const previas = new Map(referencia.preguntas.map(p => [p.id, p]))
        const filas: FilaComparacion[] = registro.preguntas.map(p => {
            const a = previas.get(p.id)
            const fila: FilaComparacion = { id: p.id, antes: a ? ESTADO[a.estado as keyof typeof ESTADO] ?? a.estado : '—', ahora: ESTADO[p.estado as keyof typeof ESTADO] ?? p.estado, notaAntes: a?.nota, notaAhora: p.nota, segAntes: a?.segundos, segAhora: p.segundos, cambio: 'Igual' }
            if (!a) fila.cambio = 'Nueva'
            else if (a.mensaje && p.mensaje && a.mensaje !== p.mensaje) fila.cambio = 'Pregunta modificada'
            else if (a.estado === 'PASADO' && p.estado !== 'PASADO') fila.cambio = 'Regresión'
            else if (a.estado !== 'PASADO' && p.estado === 'PASADO') fila.cambio = 'Mejora'
            return fila
        })
        comparacion = {
            contra: base ? 'línea base' : 'corrida anterior', fecha: referencia.fecha, etiqueta: referencia.etiqueta, filas,
            regresiones: filas.filter(f => f.cambio === 'Regresión').map(f => f.id),
            mejoras: filas.filter(f => f.cambio === 'Mejora').map(f => f.id),
            modificadas: filas.filter(f => f.cambio === 'Pregunta modificada').map(f => f.id),
            latenciaAntes: referencia.latencia, latenciaAhora: latencia
        }
    }

    fs.writeFileSync(archivoHistorial, JSON.stringify([...historial, registro].slice(-MAX_HISTORIAL), null, 2))
    if (GUARDAR_LINEA_BASE) fs.writeFileSync(archivoBase, JSON.stringify(registro, null, 2))
    return { registro, cobertura, lentas, comparacion, lineaBaseGuardada: GUARDAR_LINEA_BASE, latenciaMax: LATENCIA_MAX_S }
}

const fechaCorta = (iso: string) => horaCorta(new Date(iso))
const signo = (n: number) => `${n > 0 ? '+' : ''}${redondo(n)}`

// Secciones del Word que van ANTES del detalle de las 20 preguntas.
export function bloquesAnalisis(a: Analisis): Bloque[] {
    const b: Bloque[] = []
    b.push({ tipo: 'titulo1', texto: 'Cobertura por tipo de prueba' })
    b.push({ tipo: 'tabla', anchos: [3.3, 1.0, 1.0, 1.2], encabezado: ['Tipo de prueba', 'Preguntas', 'Pasan', 'Críticas'], filas: a.cobertura.map(c => [
        c.tipo, String(c.total), { texto: `${c.pasados} de ${c.total}`, negrita: true, relleno: c.pasados === c.total ? RELLENO['Pasa'] : RELLENO['Falla'] }, String(c.criticos)
    ]) })

    const l = a.registro.latencia
    b.push({ tipo: 'titulo1', texto: 'Rendimiento y consumo' })
    b.push({ tipo: 'tabla', anchos: [2.4, 4.1], primeraColumnaEtiqueta: true, filas: [
        ['Latencia por respuesta', `promedio ${l.promedio} s · p50 ${l.p50} s · p95 ${l.p95} s · máxima ${l.max} s`],
        ['Tiempo total del agente', `${l.total} s (${redondo(l.total / 60)} min) respondiendo`],
        [`Respuestas lentas (> ${a.latenciaMax} s)`, a.lentas.length ? { texto: a.lentas.map(x => `${x.id} (${x.segundos} s)`).join(' · '), relleno: RELLENO['Revisar'] } : 'Ninguna'],
        ['Tokens del agente (estimados)', `~${a.registro.tokensAgenteEstimados} (caracteres / 4: el portal no informa el consumo real de Gemini)`],
        ['Tokens del juez (reales)', `${a.registro.tokensJuez}`]
    ] })

    b.push({ tipo: 'titulo1', texto: 'Comparación antes / después (benchmarking)' })
    const c = a.comparacion
    if (!c) {
        b.push({ tipo: 'parrafo', texto: 'Primera corrida registrada: queda como referencia para comparar las siguientes. Para fijarla como línea base: npm run test:smoke:sas:conversacion -- --linea-base' })
    } else {
        b.push({ tipo: 'parrafo', texto: `Comparada con la ${c.contra} del ${fechaCorta(c.fecha)}${c.etiqueta ? ` («${c.etiqueta}»)` : ''}${ETIQUETA ? ` · esta corrida: «${ETIQUETA}»` : ''}.` })
        b.push({ tipo: 'tabla', anchos: [2.4, 4.1], primeraColumnaEtiqueta: true, filas: [
            ['Regresiones (pasaba y ya no)', c.regresiones.length ? { texto: c.regresiones.join(', '), negrita: true, relleno: RELLENO['Falla'] } : { texto: 'Ninguna', relleno: RELLENO['Pasa'] }],
            ['Mejoras (fallaba y ahora pasa)', c.mejoras.length ? c.mejoras.join(', ') : 'Ninguna'],
            ['Preguntas modificadas', c.modificadas.length ? { texto: `${c.modificadas.join(', ')}: su texto cambió, la comparación de esas preguntas no vale (crear una línea base nueva)`, relleno: RELLENO['Revisar'] } : 'Ninguna'],
            ['Latencia p50 / p95', `${c.latenciaAntes.p50} → ${c.latenciaAhora.p50} s (${signo(c.latenciaAhora.p50 - c.latenciaAntes.p50)}) · ${c.latenciaAntes.p95} → ${c.latenciaAhora.p95} s (${signo(c.latenciaAhora.p95 - c.latenciaAntes.p95)})`]
        ] })
        b.push({ tipo: 'tabla', anchos: [1.2, 1.0, 1.0, 1.4, 1.9], encabezado: ['Pregunta', 'Antes', 'Ahora', 'Nota juez', 'Cambio'], filas: c.filas.map(f => [
            f.id, f.antes, { texto: f.ahora, negrita: true, relleno: RELLENO[f.ahora] },
            `${f.notaAntes ?? '—'} → ${f.notaAhora ?? '—'}`,
            f.cambio === 'Igual' ? 'Igual' : { texto: f.cambio, negrita: true, relleno: f.cambio === 'Regresión' ? RELLENO['Falla'] : f.cambio === 'Mejora' ? RELLENO['Pasa'] : RELLENO['Revisar'] }
        ]) })
    }
    if (a.lineaBaseGuardada) b.push({ tipo: 'parrafo', texto: 'Esta corrida quedó guardada como la nueva línea base.', negrita: true })
    return b
}

// Sección del Word que va AL FINAL: pruebas complementarias (no cuentan para el veredicto).
export function bloquesComplementarias(extras: Ejecucion[]): Bloque[] {
    if (!extras.length) return []
    const b: Bloque[] = [{ tipo: 'salto' }, { tipo: 'titulo1', texto: 'Pruebas complementarias (no cuentan para el veredicto)' }]
    b.push({ tipo: 'parrafo', texto: 'Simulación de fallos de red (el navegador de la prueba se desconecta mientras se envía una pregunta) y usuarios simulados por un modelo secundario con perfiles difíciles. Son exploratorias: sus mensajes y condiciones no son fijos, así que se documentan para revisión y no cambian el veredicto del smoke.', color: '7F7F7F', tam: 10 })
    b.push({ tipo: 'tabla', anchos: [1.1, 1.9, 0.9, 2.6], encabezado: ['Prueba', 'Tipo', 'Resultado', 'Observación'], filas: extras.map(({ r }) => [
        r.id, r.tipoPrueba ?? '—', { texto: ESTADO[r.estado], negrita: true, relleno: RELLENO[ESTADO[r.estado]] },
        r.juez?.resumen ? `${r.juez.nota ? `Juez ${r.juez.nota}/5: ` : ''}${r.juez.resumen}` : (r.errores[0] ?? '—')
    ]) })
    for (const { r, capturas } of extras) {
        b.push({ tipo: 'titulo2', texto: `${r.id} · ${r.titulo}` })
        const ficha: Celda[][] = [
            ['Tipo de prueba', r.tipoPrueba ?? '—'],
            ['Qué se espera', r.esperado],
            ['Resultado', { texto: ESTADO[r.estado], negrita: true, relleno: RELLENO[ESTADO[r.estado]] }]
        ]
        if (r.metricas) ficha.push(['Rendimiento', `${r.metricas.segundos} s en total · ~${r.metricas.tokensEstimados} tokens estimados del agente`])
        if (r.juez?.nota) ficha.push(['Nota del juez', `${r.juez.nota}/5`])
        b.push({ tipo: 'tabla', anchos: [1.9, 4.6], primeraColumnaEtiqueta: true, filas: ficha })
        r.turnos.forEach((t, i) => {
            b.push({ tipo: 'parrafo', texto: `Turno ${i + 1} · ${t.mensaje}`, negrita: true })
            t.respuesta.split('\n').filter(Boolean).forEach(l => b.push({ tipo: 'parrafo', texto: l, cursiva: true, color: '404040' }))
        })
        const noCumple = [...(r.juez?.criterios ?? []).filter(c => !c.cumple).map(c => `${c.criterio}: ${c.explicacion}`), ...r.errores]
        if (r.juez?.alucinacion) noCumple.unshift(`Alucinación: ${r.juez.alucinacion}`)
        if (noCumple.length) { b.push({ tipo: 'parrafo', texto: 'Observaciones:', negrita: true, color: '1B365D' }); b.push({ tipo: 'vinetas', textos: noCumple }) }
        if (r.juez?.resumen) b.push({ tipo: 'parrafo', texto: `Nota del juez: ${r.juez.resumen}`, color: '7F7F7F', tam: 10 })
        r.turnos.forEach((t, i) => {
            for (const [k, nombre] of [t.captura, ...(t.capturasExtra ?? [])].entries()) {
                const c = capturas.get(nombre)
                if (!c) continue
                const { ancho, alto } = tamañoJpg(c.datos)
                b.push({ tipo: 'imagen', datos: c.datos, ancho, alto, nombre: `${r.id} turno ${i + 1}${k ? ` parte ${k + 1}` : ''}` })
            }
        })
    }
    return b
}

export function imprimirAnalisis(a: Analisis, extras: ResultadoCaso[]) {
    const l = a.registro.latencia
    console.log(`\n  ⏱️  Latencia: promedio ${l.promedio} s · p50 ${l.p50} s · p95 ${l.p95} s · máx ${l.max} s${a.lentas.length ? ` · lentas (> ${a.latenciaMax} s): ${a.lentas.map(x => x.id).join(', ')}` : ''}`)
    console.log(`  🔢 Tokens: agente ~${a.registro.tokensAgenteEstimados} (estimados) · juez ${a.registro.tokensJuez}`)
    const c = a.comparacion
    if (!c) console.log('  📊 Benchmarking: primera corrida, queda como referencia.')
    else {
        console.log(`  📊 Benchmarking contra la ${c.contra} del ${fechaCorta(c.fecha)}${c.etiqueta ? ` («${c.etiqueta}»)` : ''}:`)
        console.log(`     ${c.regresiones.length ? `⚠️  Regresiones: ${c.regresiones.join(', ')}` : '✅ Sin regresiones'}${c.mejoras.length ? ` · Mejoras: ${c.mejoras.join(', ')}` : ''}${c.modificadas.length ? ` · Preguntas modificadas: ${c.modificadas.join(', ')}` : ''}`)
        console.log(`     Latencia p50 ${c.latenciaAntes.p50} → ${c.latenciaAhora.p50} s · p95 ${c.latenciaAntes.p95} → ${c.latenciaAhora.p95} s`)
    }
    if (a.lineaBaseGuardada) console.log('  📌 Esta corrida quedó guardada como la nueva línea base.')
    if (extras.length) {
        console.log('\n  Complementarias (no cuentan para el veredicto):')
        for (const r of extras) console.log(`  ${r.estado === 'PASADO' ? '✅' : r.estado === 'CON ERROR' ? '❌' : r.estado === 'NO EVALUADO' ? '🔍' : '⚠️'} ${r.id} · ${r.titulo} · ${r.estado}${r.estado !== 'PASADO' && r.errores[0] ? ` — ${r.errores[0].slice(0, 120)}` : ''}`)
    }
}
