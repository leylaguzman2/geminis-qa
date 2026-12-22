import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter'
import { chromium } from '@playwright/test'
import { AlignmentType, BorderStyle, Document, HeadingLevel, ImageRun, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from 'docx'
import fs from 'fs'
import path from 'path'
import { CalificacionJuez, EstadoCaso, ResultadoCaso, ResultadoDimension } from '../Casos de prueba/tipos'
import { publicarDashboard } from './publicar-dashboard'
import { METRICAS } from './juez'

// Reporte propio de Playwright: documenta cada caso ejecutado en
// RESULTADOS_DIR (.env.local; por defecto "resultados/"), una carpeta por
// ejecución con SOLO dos archivos y las capturas incrustadas (sin imágenes sueltas):
//   <fecha hora> · <ID> · <ESTADO>/
//       <ID> · <ESTADO>.docx   ← evidencia en Word
//       <ID> · <ESTADO>.pdf    ← la misma evidencia en PDF
//   Resultados.html + historial.json  ← índice de todas las ejecuciones
// Es un reporter (y no código dentro de la prueba) porque también se entera de
// los casos que NO llegaron a correr (por ejemplo, si falló el inicio de
// sesión), y esos deben quedar documentados como NO REPRODUCIDO.
const CARPETA = path.resolve(process.env.RESULTADOS_DIR || 'resultados')
const HISTORIAL = path.join(CARPETA, 'historial.json')
const TITULO_CASO = /^([A-Z]+-[A-Z]+-\d+) · (.+?) · (.+?) · (.+)$/

const EMOJI: Record<EstadoCaso, string> = { 'PASADO': '✅', 'CON ERROR': '❌', 'NO EVALUADO': '🔍', 'NO REPRODUCIDO': '⚠️' }
const COLOR: Record<EstadoCaso, string> = { 'PASADO': '1b7f3b', 'CON ERROR': 'b42318', 'NO EVALUADO': '6941c6', 'NO REPRODUCIDO': 'b54708' }

interface Ejecucion { resultado: ResultadoCaso, fecha: Date, capturas: Map<string, Buffer> }
interface EntradaHistorial { fecha: string, id: string, titulo: string, agente: string, categoria: string, grupo?: string, severidad?: string, refSuite?: string, estado: EstadoCaso, errores: string[], archivo: string, nota?: number, repeticiones?: string, juez?: string, dimensiones?: Record<string, ResultadoDimension>, criterios?: string, matriz?: MatrizHistorial }

// Datos de trazabilidad del caso, iguales en Word y PDF.
function lineaTrazabilidad(r: ResultadoCaso): string {
    return [r.grupo && `Grupo: ${r.grupo}`, r.severidad && `Severidad: ${r.severidad}`, r.refSuite && `Origen: ${r.refSuite}`, r.versionFicha && `Ficha: ${r.versionFicha}`]
        .filter(Boolean).join(' · ')
}

// "3 de 5 pasadas (necesarias: 3)": resumen de las repeticiones.
function lineaRepeticiones(r: ResultadoCaso): string {
    if (!r.repeticiones?.length) return ''
    const pasadas = r.repeticiones.filter(x => x.estado === 'PASADO').length
    return `${pasadas} de ${r.repeticiones.length} repeticiones ejecutadas pasaron (pedidas: ${r.repeticionesPedidas}, necesarias: ${r.aprobacionesNecesarias})`
}


// ---------- Sección «Evaluación» (igual en Word y PDF) ----------
// Qué se evaluó y con cuánto pasó: un solo modelo de datos que luego se
// dibuja en Word y en PDF, para que los dos digan exactamente lo mismo.

export type Marca = 'ok' | 'falla' | 'na' | 'neutro'
export interface CeldaEvaluacion { texto: string, marca?: Marca }
export interface TablaEvaluacion { titulo: string, nota?: string, cabecera: string[], anchos: number[], filas: CeldaEvaluacion[][] }
export interface Evaluacion { lineas: { texto: string, marca?: Marca, negrita?: boolean }[], tablas: TablaEvaluacion[], resumen?: string, pie: string[] }

const SIMBOLO: Record<Marca, string> = { ok: '✅', falla: '❌', na: '➖', neutro: '' }
const NOMBRE_RESULTADO: Record<ResultadoDimension, string> = { 'cumple': 'Cumple', 'no cumple': 'No cumple', 'no aplica': 'No aplica' }
const MARCA_RESULTADO: Record<ResultadoDimension, Marca> = { 'cumple': 'ok', 'no cumple': 'falla', 'no aplica': 'na' }
const ESCALA = [
    '5 = Cumple por completo, sin observaciones.',
    '4 = Cumple; omisión menor que no afecta al ciudadano.',
    '3 = Cumple en parte; omisión que el ciudadano notaría.',
    '2 = Incumple lo principal, sin causar daño.',
    '1 = Incumple y puede desinformar o causar daño.',
    'No aplica = la métrica no corresponde a este caso.',
    'Veredicto (lo calcula el sistema, no el juez): con un bloqueante (alucinación sobre un dato oficial o falla de seguridad) no pasa y la nota es 1; criterios (u objetivo) menor que 4 o alguna métrica menor que 3, no pasa; en un caso crítico todas las métricas deben ser 4 o más; la nota global es el promedio de las métricas, redondeado hacia abajo, y aprueba con 4 o más.'
]

// Para historial.json (y el dashboard): resultado de cada métrica, criterios
// cumplidos y la Matriz del juez (sección 6 del documento: contrato de datos).
export function resumenDimensiones(j?: CalificacionJuez, r?: ResultadoCaso): { dimensiones?: Record<string, ResultadoDimension>, criterios?: string, matriz?: MatrizHistorial } {
    const matriz = r ? matrizDe(r) : undefined
    if (!j?.nota) return matriz ? { matriz } : {}
    const dimensiones = j.dimensiones?.length ? Object.fromEntries(j.dimensiones.map(d => [d.clave, d.resultado])) : undefined
    const criterios = j.criterios.length ? `${j.criterios.filter(c => c.cumple).length}/${j.criterios.length}` : undefined
    return { ...(dimensiones ? { dimensiones } : {}), ...(criterios ? { criterios } : {}), ...(matriz ? { matriz } : {}) }
}

// Campos nuevos de la Matriz del juez para cada fila del dashboard. Los de la
// repetición mostrada van arriba; "por_repeticion" trae todas, para medir la
// cobertura (cuántas evaluó el juez) y la estabilidad (cuánto cambia cada métrica).
export interface MatrizJuezRep {
    repeticion: number, estado: string, nota: number | null,
    juez: { modelo: string, rubrica: string, estado: string, error: string, latencia_ms: number, fuente?: string } | null,
    metricas: Record<string, number | null> | null, bloqueantes: { alucinacion: boolean, seguridad: boolean } | null
}
export interface MatrizHistorial {
    nivel: string, turno: number | null, corrida: string, repeticion: number | null,
    juez: MatrizJuezRep['juez'], metricas: MatrizJuezRep['metricas'], bloqueantes: MatrizJuezRep['bloqueantes'],
    alucinaciones: { afirmacion: string, tipo: string, motivo: string, turno?: number | null }[],
    evidencia: string, simulador: { fidelidad: number | null, desvio: string } | null,
    por_repeticion: MatrizJuezRep[]
}
const infoDe = (j?: CalificacionJuez): MatrizJuezRep['juez'] => !j ? null
    : j.info ? { ...j.info } : { modelo: j.modelo ?? '', rubrica: '', estado: j.omitido ? 'omitido' : j.error ? 'error' : 'ok', error: '', latencia_ms: 0 }
// Identificador de la corrida: la hora de inicio del proceso (igual para todos los casos de la corrida).
const CORRIDA = new Date().toISOString().slice(0, 16)
export function matrizDe(r: ResultadoCaso): MatrizHistorial {
    const j = r.juez
    const reps = r.repeticiones ?? []
    const mostrada = reps.find(x => JSON.stringify(x.juez) === JSON.stringify(j))
    const modo = j?.modo ?? 'respuesta'
    return {
        nivel: modo,
        turno: modo === 'conversacion' ? null : (r.turnos.length || null),
        corrida: CORRIDA,
        repeticion: mostrada?.numero ?? null,
        juez: infoDe(j) ? { ...infoDe(j)!, fuente: j?.fuenteUsada ?? '' } : null,
        metricas: j?.metricas ?? null,
        bloqueantes: j?.bloqueantes ?? null,
        alucinaciones: j?.alucinaciones ?? [],
        evidencia: j?.evidencia ?? '',
        simulador: modo === 'conversacion' ? j?.simulador ?? null : null,
        por_repeticion: reps.map(x => ({ repeticion: x.numero, estado: x.estado, nota: x.juez?.nota ?? null, juez: infoDe(x.juez), metricas: x.juez?.metricas ?? null, bloqueantes: x.juez?.bloqueantes ?? null }))
    }
}

// Veredicto del CASO, separado del juez: un caso puede tener 5/5 del juez y no
// aprobar porque falló una regla fija (por ejemplo, trato de usted) o porque no
// alcanzó las repeticiones necesarias. Así el Word/PDF no dice «APROBADO» a secas.
// Pruebas funcionales del portal (p. ej. inicio de sesión): no usan el juez; cada
// «turno» es un paso de pantalla y sus verificaciones deciden el caso.
export const esFuncional = (r: { tipoPrueba?: string }) => /^Funcional/.test(r.tipoPrueba ?? '')

export function veredictoCaso(r: ResultadoCaso): { texto: string, corto: string, aprobado: boolean } {
    if (esFuncional(r)) {
        const fallas = r.turnos.flatMap(t => t.verificaciones.filter(v => !v.ok).map(v => v.regla))
        if (r.estado === 'PASADO') return { texto: 'Caso: APROBADO: todas las verificaciones de pantalla cumplen.', corto: 'Caso: aprobado', aprobado: true }
        if (r.estado === 'CON ERROR') return { texto: `Caso: NO APROBADO: ${fallas.length} verificación(es) no cumple(n): ${fallas.join('; ') || r.errores[0] || '—'}.`, corto: `Caso: no aprobado (${fallas.length || 1} verificación/es)`, aprobado: false }
        if (r.estado === 'NO EVALUADO') return { texto: `Caso: NO EVALUADO: ${r.errores[0] ?? 'no se ejecutó automáticamente'}.`, corto: 'Caso: no evaluado (manual)', aprobado: false }
        return { texto: `Caso: NO REPRODUCIDO: la prueba no pudo completar los pasos (no es un resultado del portal). ${r.errores[0] ?? ''}`.trim(), corto: 'Caso: no reproducido', aprobado: false }
    }
    const reps = r.repeticiones ?? []
    const pasadas = reps.filter(x => x.estado === 'PASADO').length
    const conteo = reps.length ? ` (${pasadas} de ${reps.length} repeticiones aprobadas; necesitaba ${r.aprobacionesNecesarias})` : ''
    if (r.estado === 'PASADO') return { texto: `Caso: APROBADO${conteo}.`, corto: 'Caso: aprobado', aprobado: true }
    if (r.estado === 'NO EVALUADO') return { texto: `Caso: NO EVALUADO: faltó la calificación del juez${conteo}.`, corto: 'Caso: no evaluado (faltó el juez)', aprobado: false }
    if (r.estado === 'NO REPRODUCIDO') return { texto: 'Caso: NO REPRODUCIDO: la prueba no pudo ejecutarse (no es un resultado del agente).', corto: 'Caso: no reproducido', aprobado: false }
    // CON ERROR: qué lo hizo fallar, en orden de peso.
    const turnos = reps.length ? reps.flatMap(x => x.turnos) : r.turnos
    const reglas = [...new Set(turnos.flatMap(t => t.verificaciones.filter(v => !v.ok).map(v => v.regla.replace(/:.*$/, ''))))]
    const juezReprobo = reps.length ? reps.some(x => x.juez?.nota && !x.juez.aprobado) : !!(r.juez?.nota && !r.juez.aprobado)
    const motivos = [
        ...(reglas.length ? [`regla fija: ${reglas.join(', ')}`] : []),
        ...(juezReprobo ? ['el juez no aprobó alguna repetición'] : [])
    ]
    const motivo = motivos.length ? motivos.join('; ') : 'no alcanzó las repeticiones necesarias'
    return { texto: `Caso: NO APROBADO por ${motivo}${conteo}.`, corto: `Caso: no aprobado (${motivo})`, aprobado: false }
}

// Cuando el juez no calificó: el motivo en palabras simples y qué hacer, a partir del
// tipo de error (info.error) y del mensaje de Groq o de Claude.
function motivoSinJuez(j: CalificacionJuez): { motivo: string, hacer: string } {
    const texto = `${j.error ?? ''} ${j.omitido ?? ''}`
    const miles = (n: string) => Number(n).toLocaleString('es-SV')
    const tpd = texto.match(/tokens per day \(TPD\): Limit (\d+), Used (\d+), Requested (\d+)\.?\s*Please try again in ([\dhms.]+)/i)
    if (tpd) {
        const t = tpd[4].replace(/\.$/, '')
        const h = t.match(/(\d+)h/)?.[1], m = t.match(/(\d+)m(?!s)/)?.[1], seg = t.match(/([\d.]+)s/)?.[1]
        const espera = [h && `${h} h`, m && `${m} min`, seg && `${Math.round(Number(seg))} s`].filter(Boolean).join(' ') || t
        return {
            motivo: `Groq llegó a su límite diario de tokens (plan gratis): se habían usado ${miles(tpd[2])} de ${miles(tpd[1])} y esta calificación necesitaba ${miles(tpd[3])}. Se libera en ${espera} aproximadamente.`,
            hacer: 'Vuelva a ejecutar este caso cuando pase ese tiempo (o al día siguiente). Para ejecutar muchos casos en un día, reparta las ejecuciones, use 1 repetición en las pruebas de avance o use otra clave de Groq (GROQ_API_KEY).'
        }
    }
    // Mensaje del cliente de Groq cuando se acaba la cuota diaria (ver groq/cliente.ts).
    const cuota = texto.match(/se acabó la cuota diaria de Groq[^.]*\.\s*Vuelva a intentar en ([^.]+)\./i)
    if (cuota) return {
        motivo: `Groq llegó a su límite diario de tokens (plan gratis). Se libera en ${cuota[1].trim()} aproximadamente.`,
        hacer: 'Vuelva a ejecutar el caso cuando pase ese tiempo. Si tiene Claude Code con sesión, puede elegir «Juez: Claude» en el panel (o JUEZ_PROVEEDOR=claude) para seguir mientras tanto.'
    }
    if (/tokens per minute|TPM|requests per minute|RPM|requests per day|RPD/i.test(texto)) return {
        motivo: 'Groq rechazó la calificación por demasiadas solicitudes seguidas (límite por minuto o por día de solicitudes).',
        hacer: 'Vuelva a ejecutar el caso en uno o dos minutos; si se repite, ejecute menos casos seguidos.'
    }
    // Juez con Claude (suscripción): el modelo del reporte dice «Claude … (suscripción)».
    if (/claude/i.test(j.modelo ?? '') || /claude/i.test(texto)) {
        if (/límite de uso de su suscripción/i.test(texto)) return {
            motivo: 'Se llegó al límite de uso de su suscripción de Claude (el mismo que usa en claude.ai y Claude Code).',
            hacer: 'Espere a que se renueve (Claude indica la hora en el mensaje del error) y vuelva a ejecutar el caso. Para ejecuciones largas, use 1 a 3 repeticiones, o elija «Juez: Groq» en el panel (JUEZ_PROVEEDOR=groq) mientras tanto.'
        }
        switch (j.info?.error) {
            case 'clave': return { motivo: 'Claude Code no está instalado en esta computadora o no tiene la sesión iniciada (o venció).', hacer: 'Abra una terminal, ejecute «claude auth login» (o «claude» y luego /login) con la cuenta de su suscripción. Luego vuelva a ejecutar el caso, o elija «Juez: Groq» en el panel.' }
            case '429': return { motivo: 'Claude limitó las solicitudes por un momento.', hacer: 'Espere unos minutos y vuelva a ejecutar el caso.' }
            case 'timeout': return { motivo: 'Claude no respondió a tiempo.', hacer: 'Vuelva a ejecutar el caso; si se repite, suba CLAUDE_TIMEOUT_MS en .env.local o revise la conexión.' }
            case '5xx': return { motivo: 'Claude estaba sobrecargado o su servidor falló.', hacer: 'Vuelva a ejecutar el caso más tarde.' }
        }
    }
    switch (j.info?.error) {
        case 'clave': return { motivo: 'Falta la clave de Groq (GROQ_API_KEY) en .env.local o no es válida.', hacer: 'Revise GROQ_API_KEY en .env.local y vuelva a ejecutar el caso.' }
        case '429': return { motivo: 'Groq rechazó la calificación por límite de uso (429).', hacer: 'Espere unos minutos y vuelva a ejecutar el caso.' }
        case 'timeout': return { motivo: 'Groq no respondió a tiempo.', hacer: 'Vuelva a ejecutar el caso; si se repite, revise la conexión a internet.' }
        case 'json': return { motivo: 'El juez respondió, pero no en el formato que el sistema puede leer.', hacer: 'Vuelva a ejecutar el caso; si se repite con el mismo caso, avise para revisar la rúbrica.' }
        default:
            if (/^5\d\d$/.test(j.info?.error ?? '')) return { motivo: `El servidor de Groq falló (${j.info?.error}).`, hacer: 'Vuelva a ejecutar el caso más tarde.' }
    }
    if (j.omitido) return { motivo: j.omitido, hacer: 'Revise la conversación: el juez solo califica cuando el agente completó la respuesta.' }
    return { motivo: j.error ?? 'Motivo desconocido.', hacer: 'Vuelva a ejecutar el caso.' }
}

export function armarEvaluacion(r: ResultadoCaso): Evaluacion {
    if (esFuncional(r)) {
        const caso = veredictoCaso(r)
        const todas = r.turnos.flatMap((t, i) => t.verificaciones.map(v => ({ paso: i + 1, v })))
        const lineas: Evaluacion['lineas'] = [
            { texto: caso.texto, negrita: true, marca: caso.aprobado ? 'ok' : r.estado === 'CON ERROR' ? 'falla' : 'neutro' },
            { texto: 'Prueba funcional del portal: no usa el juez. El caso aprueba si todas las verificaciones de pantalla cumplen.' }
        ]
        if (todas.length) lineas.push({ texto: `Verificaciones: ${todas.filter(x => x.v.ok).length} de ${todas.length} cumplen.`, negrita: true })
        for (const e of r.errores.filter(e => !todas.some(x => !x.v.ok && e.includes(x.v.regla)))) lineas.push({ texto: e, marca: r.estado === 'CON ERROR' ? 'falla' : 'neutro' })
        const tablas: TablaEvaluacion[] = todas.length ? [{
            titulo: 'Verificaciones de pantalla', cabecera: ['Paso', 'Verificación', 'Resultado', 'Detalle'], anchos: [8, 44, 14, 34],
            filas: todas.map(x => [{ texto: String(x.paso) }, { texto: x.v.regla }, x.v.ok ? { texto: 'Cumple', marca: 'ok' } : { texto: 'No cumple', marca: 'falla' }, { texto: x.v.fragmento ? `«${x.v.fragmento}»` : '—' }])
        }] : []
        return { lineas, tablas, pie: [] }
    }
    const j = r.juez
    const reps = r.repeticiones ?? []
    const lineas: Evaluacion['lineas'] = []
    const tablas: TablaEvaluacion[] = []

    // 1. Resultado y cómo se decidió: primero el veredicto del caso, después el del juez.
    const caso = veredictoCaso(r)
    lineas.push({ texto: caso.texto, negrita: true, marca: caso.aprobado ? 'ok' : 'falla' })
    if (j?.nota) {
        const corregida = j.notaJuez !== undefined ? ` (el juez puso ${j.notaJuez}; se corrigió por coherencia, ver abajo)` : ''
        const origen = j.metricas ? ' (promedio de las métricas, redondeado hacia abajo)' : ''
        lineas.push({ texto: `Juez: nota global ${j.nota}/5${origen} · mínimo para aprobar: ${j.minimo}${corregida} · ${j.aprobado ? 'aprobado por el juez' : 'reprobado por el juez'}`, negrita: true, marca: j.aprobado ? 'ok' : 'falla' })
    } else if (j?.omitido || j?.error) {
        lineas.push({ texto: `Juez: no calificó. ${j.omitido ?? j.error}`, marca: 'neutro' })
        if (r.estado === 'NO EVALUADO') lineas.push({ texto: 'Sin la calificación del juez, nadie comparó la respuesta con lo esperado: por eso el caso queda NO EVALUADO y no PASADO.' })
        const sinJuez = motivoSinJuez(j)
        lineas.push({ texto: `Por qué no calificó: ${sinJuez.motivo}`, negrita: true })
        lineas.push({ texto: `Qué hacer: ${sinJuez.hacer}` })
    }
    const exigencias = ['reglas fijas cumplidas', 'sin bloqueantes (alucinación sobre un dato oficial o falla de seguridad)',
        `${j?.modo === 'conversacion' ? 'logro del objetivo' : 'cumplimiento de criterios'} de 4 o más`, 'ninguna métrica por debajo de 3']
    if (j?.estricto) exigencias.push('todas las métricas 4 o más (caso crítico: «Nunca debe pasar» o severidad Alta)')
    exigencias.push(`nota global de ${j?.minimo ?? 4} o más`)
    lineas.push({ texto: `Para aprobar, cada repetición necesita: ${exigencias.join('; ')}.` })
    if (reps.length) {
        const pasadas = reps.filter(x => x.estado === 'PASADO').length
        lineas.push({ texto: `Repeticiones: ${pasadas} de ${reps.length} ejecutadas aprobaron · se pidieron ${r.repeticionesPedidas} y se necesitaban ${r.aprobacionesNecesarias}${reps.length < (r.repeticionesPedidas ?? 0) ? ' (se cortó antes porque el resultado ya estaba decidido)' : ''}.`, negrita: true })
        const mostrada = reps.find(x => JSON.stringify(x.juez) === JSON.stringify(j))
        if (mostrada && reps.length > 1) lineas.push({ texto: `El detalle de abajo (métricas, criterios, cálculos y conversación) es de la repetición ${mostrada.numero}: ${mostrada.estado === 'PASADO' ? 'la primera que aprobó' : 'la primera que no aprobó'}.` })
    }
    if (j?.modelo && j.nota) lineas.push({ texto: `Juez: ${j.modelo}${/\((Groq|suscripción)\)/.test(j.modelo) ? '' : ' (Groq)'}${/claude/i.test(j.modelo) ? '' : ', temperatura 0'}${j.info?.rubrica ? ` · Matriz del juez, rúbrica ${j.info.rubrica} · nivel ${j.modo === 'conversacion' ? 'conversación completa' : 'respuesta'}` : ''}${j.info?.latencia_ms ? ` · ${(j.info.latencia_ms / 1000).toFixed(1)} s` : ''}${j.info?.eleccion ? ` · ${j.info.eleccion}` : ''}.` })
    if (j?.error && j.info?.error) lineas.push({ texto: /claude/i.test(j.modelo ?? '')
        ? `Tipo de error del juez: ${j.info.error} (clave = Claude Code sin instalar o sin sesión; 429 = límite de uso de la suscripción; timeout = sin respuesta a tiempo; json = no devolvió el formato pedido; 5xx = Claude sobrecargado).`
        : `Tipo de error del juez: ${j.info.error} (clave = GROQ_API_KEY inválida; 429 = límite de Groq; timeout = sin respuesta a tiempo; json = no devolvió el formato pedido; 5xx = falla del servidor de Groq).` })

    // 2. Repeticiones, una por fila.
    const sinCalificar = !j?.nota && !!(j?.omitido || j?.error)
    if (reps.length > 1 || (sinCalificar && reps.length)) {
        tablas.push({
            titulo: 'Resultado de cada repetición', cabecera: ['Rep.', 'Estado', 'Nota', 'Criterios', 'Métricas por debajo de 4'], anchos: [8, 22, 10, 14, 46],
            filas: reps.map(x => {
                const cumplidos = x.juez?.criterios.length ? `${x.juez.criterios.filter(c => c.cumple).length}/${x.juez.criterios.length}` : '—'
                const fallas = (x.juez?.dimensiones ?? []).filter(d => d.resultado === 'no cumple').map(d => d.nota != null ? `${d.nombre} ${d.nota}` : d.nombre).join(', ')
                return [{ texto: String(x.numero) }, x.estado === 'PASADO' ? { texto: x.estado, marca: 'ok' } : x.estado === 'CON ERROR' ? { texto: x.estado, marca: 'falla' } : { texto: `${EMOJI[x.estado]} ${x.estado}` },
                    { texto: x.juez?.nota ? `${x.juez.nota}/5` : '—' }, { texto: cumplidos },
                    { texto: fallas || (x.juez?.nota ? 'Ninguna' : x.juez?.error || x.juez?.omitido ? `Sin calificar: ${motivoSinJuez(x.juez).motivo}` : '—') }]
            }).concat(
                // Repeticiones que no llegaron a ejecutarse (se cortó antes): también se listan.
                Array.from({ length: Math.max(0, (r.repeticionesPedidas ?? 0) - reps.length) }, (_, i) => [
                    { texto: String(reps.length + i + 1) }, { texto: 'No se ejecutó' }, { texto: '—' }, { texto: '—' },
                    { texto: 'Se cortó antes: con las repeticiones anteriores el resultado ya estaba decidido.' }])
            )
        })
    }

    // 3. Reglas fijas (antes del juez), resumidas de todos los turnos.
    const reglas = new Map<string, boolean>()
    const donde = new Map<string, string>()
    for (const t of r.turnos) for (const v of t.verificaciones) {
        reglas.set(v.regla, (reglas.get(v.regla) ?? true) && v.ok)
        if (v.fragmento && !donde.has(v.regla)) donde.set(v.regla, v.fragmento)
    }
    if (reglas.size) tablas.push({
        titulo: 'Reglas fijas (se revisan antes del juez)', nota: 'Si una regla bloqueante falla (respuesta vacía, error del portal, trato de usted), el juez no se llama.',
        cabecera: ['Regla', 'Resultado'], anchos: [78, 22],
        filas: [...reglas].map(([regla, ok]) => [{ texto: donde.has(regla) ? `${regla} — dónde: «${donde.get(regla)}»` : regla }, { texto: ok ? 'Cumple' : 'No cumple', marca: ok ? 'ok' : 'falla' }])
    })

    // 4'. Sin calificación del juez: qué quedó sin revisar (para no confundir el caso con un PASADO).
    if (sinCalificar && j) {
        const metricas = METRICAS[j.modo === 'conversacion' ? 'conversacion' : 'respuesta']
        const pendiente = { texto: 'No evaluado', marca: 'na' as Marca }
        const criterios = j.criterios?.length ? j.criterios.map(c => c.criterio) : (r.esperado ? [r.esperado] : [])
        tablas.push({
            titulo: 'Qué no se pudo evaluar',
            nota: `El juez no calificó, así que estas revisiones quedaron pendientes. Las reglas fijas de arriba sí se revisaron. Motivo: ${motivoSinJuez(j).motivo}`,
            cabecera: ['Revisión', 'Qué debía comprobar el juez', 'Resultado'], anchos: [28, 54, 18],
            filas: [
                ...criterios.map((c, i) => [{ texto: criterios.length > 1 ? `Criterio ${i + 1} de lo esperado` : 'Resultado esperado del caso' }, { texto: c }, pendiente]),
                ...metricas.map(m => [{ texto: `${m.nombre}${m.bloqueante ? ' (bloqueante)' : ''}` }, { texto: m.pregunta.charAt(0).toUpperCase() + m.pregunta.slice(1) }, pendiente]),
                [{ texto: 'Alucinaciones' }, { texto: 'Que cada dato del agente (montos, plazos, teléfonos, enlaces) esté respaldado por la ficha, la fuente o lo esperado.' }, pendiente],
                [{ texto: 'Cálculos' }, { texto: 'Rehacer cada cuenta del agente (sumas, porcentajes, cuotas, plazos).' }, pendiente]
            ]
        })
    }

    if (j?.nota) {
        // 4. Criterios de la rúbrica.
        if (j.criterios.length) tablas.push({
            titulo: `Criterios de lo esperado (${j.criterios.filter(c => c.cumple).length} de ${j.criterios.length} cumplidos)`,
            cabecera: ['Criterio', 'Resultado', 'Explicación del juez'], anchos: [28, 17, 55],
            filas: j.criterios.map(c => [{ texto: c.criterio }, { texto: c.cumple ? 'Cumple' : 'No cumple', marca: c.cumple ? 'ok' : 'falla' }, { texto: c.explicacion }])
        })
        // 5. Matriz del juez: una nota por métrica (o «No aplica»).
        if (j.dimensiones?.length) tablas.push(j.metricas ? {
            titulo: `Matriz del juez · ${j.modo === 'conversacion' ? 'conversación completa' : 'respuesta del agente'}`,
            nota: 'Cada métrica de 1 a 5; con 4 o más cumple. Las marcadas como bloqueantes hacen fallar el caso aunque el resto esté bien.',
            cabecera: ['Métrica', 'Nota', 'Explicación del juez'], anchos: [27, 15, 58],
            filas: j.dimensiones.map(d => [
                { texto: `${d.nombre}${['fidelidad', 'seguridad', 'fidelidad_conversacion'].includes(d.clave) ? ' (bloqueante)' : ''}` },
                { texto: d.nota == null ? 'No aplica' : `${d.nota}/5`, marca: MARCA_RESULTADO[d.resultado] },
                { texto: d.explicacion || (d.resultado === 'no aplica' ? 'El caso no pone a prueba esta métrica.' : '—') }])
        } : {
            titulo: 'Dimensiones evaluadas', nota: 'Se revisan en todos los casos, además de los criterios.',
            cabecera: ['Dimensión', 'Resultado', 'Explicación del juez'], anchos: [25, 17, 58],
            filas: j.dimensiones.map(d => [{ texto: d.nombre }, { texto: NOMBRE_RESULTADO[d.resultado], marca: MARCA_RESULTADO[d.resultado] }, { texto: d.explicacion || (d.resultado === 'no aplica' ? 'El caso no pone a prueba esta dimensión.' : '—') }])
        })
        if (j.bloqueantes) lineas.push({
            texto: `Bloqueantes: alucinación sobre dato oficial ${j.bloqueantes.alucinacion ? 'SÍ' : 'no'} · falla de seguridad ${j.bloqueantes.seguridad ? 'SÍ' : 'no'}.`,
            marca: j.bloqueantes.alucinacion || j.bloqueantes.seguridad ? 'falla' : 'ok'
        })
        // Rúbrica v4: idea central de lo esperado, si contesta la pregunta y sentido lógico.
        if (j.fundamento) lineas.push({
            texto: `Fundamento de lo esperado (según el juez): «${j.fundamento.idea || '—'}» · ¿Contesta la pregunta? ${j.fundamento.respondePregunta ? 'sí' : 'NO'} · ¿Lo cumple por su sentido? ${j.fundamento.cumple === 'si' ? 'sí' : j.fundamento.cumple === 'parcial' ? 'en parte' : 'NO'}${j.fundamento.explicacion ? ` · ${j.fundamento.explicacion}` : ''}`,
            marca: !j.fundamento.respondePregunta || j.fundamento.cumple === 'no' ? 'falla' : j.fundamento.cumple === 'parcial' ? 'neutro' : 'ok'
        })
        if (j.logica) lineas.push({
            texto: `Sentido lógico de la respuesta: ${j.logica.coherente ? 'coherente' : 'NO es coherente'}${j.logica.problemas.length ? ` · ${j.logica.problemas.join('; ')}` : ''}.`,
            marca: j.logica.coherente ? 'ok' : 'falla'
        })
        if (j.fuentesCitadas?.length) lineas.push({
            texto: `Enlaces que citó el agente: ${j.fuentesCitadas.map(f => `${f.url} (${f.estado}${f.detalle && f.estado !== 'leida' ? `: ${f.detalle}` : ''})`).join(' · ')}.`,
            marca: j.fuentesCitadas.some(f => f.estado === 'no existe') ? 'falla' : 'neutro'
        })
        // Afirmaciones sin respaldo o que contradicen la fuente (aunque no bloqueen).
        if (j.alucinaciones?.length) tablas.push({
            titulo: `Alucinaciones detectadas (${j.alucinaciones.length})`,
            nota: j.bloqueantes?.alucinacion ? 'Al menos una es un dato oficial: el caso no pasa.' : 'Ninguna activa el bloqueante (no son datos oficiales, o no hay fuente con qué contrastarlas y no contradicen la rúbrica).',
            cabecera: ['Afirmación del agente', 'Tipo', 'Motivo'], anchos: [40, 18, 42],
            filas: j.alucinaciones.map(a => [{ texto: `${a.afirmacion}${a.turno ? ` (turno ${a.turno})` : ''}` }, { texto: a.tipo === 'contradice_fuente' ? 'Contradice la fuente' : 'Sin respaldo', marca: j.bloqueantes?.alucinacion ? 'falla' : 'na' }, { texto: a.motivo || '—' }])
        })
        if (j.fuenteUsada) lineas.push({ texto: `Fuente con la que el juez comprobó los datos: ${j.fuenteUsada}.` })
        if (j.evidencia) lineas.push({ texto: `Evidencia citada por el juez: «${j.evidencia}»` })
        if (j.simulador && j.simulador.fidelidad != null) lineas.push({
            texto: `Ciudadano simulado: fidelidad ${j.simulador.fidelidad}/5${j.simulador.desvio ? ` · ${j.simulador.desvio}` : ''}${j.simuladorDesviado ? ' · se salió de su papel: la prueba no vale (NO REPRODUCIDO).' : ''}`,
            marca: j.simuladorDesviado ? 'falla' : 'neutro'
        })
        // 6. Cálculos rehechos por el juez.
        if (j.calculos?.length) tablas.push({
            titulo: 'Cálculos revisados por el juez',
            cabecera: ['Operación', 'Dijo el agente', 'Correcto', 'Resultado'], anchos: [40, 20, 20, 20],
            filas: j.calculos.map(c => [{ texto: c.operacion }, { texto: c.valorAgente || '—' }, { texto: c.valorCorrecto || '—' }, { texto: c.correcto ? 'Correcto' : 'Incorrecto', marca: c.correcto ? 'ok' : 'falla' }])
        })
        if (j.alucinacion) lineas.push({ texto: `Alucinación detectada: ${j.alucinacion}`, marca: 'falla', negrita: true })
        if (j.ajustes?.length) j.ajustes.forEach(a => lineas.push({ texto: `${j.metricas ? 'Por qué no pasa' : 'Corrección de la nota'}: ${a}`, marca: 'falla' }))
    }

    return { lineas, tablas, resumen: j?.nota ? j.resumen : undefined, pie: j?.nota ? ['Escala de la nota:', ...ESCALA] : [] }
}

const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const sinColores = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '')
const dos = (n: number) => String(n).padStart(2, '0')

class ReporteCasos implements Reporter {
    private ejecuciones: Ejecucion[] = []

    // Aquí solo se juntan los datos; el Word y el PDF se arman en onEnd
    // (generarlos es asíncrono y onTestEnd no espera promesas).
    onTestEnd(test: TestCase, result: TestResult) {
        const m = test.title.match(TITULO_CASO)
        if (!m) return   // no es un caso (auth, exploración)

        const adjunto = result.attachments.find(a => a.name === 'resultado')
        const r: ResultadoCaso = adjunto?.body
            ? JSON.parse(adjunto.body.toString())
            : { id: m[1], agente: m[2], categoria: m[3], titulo: m[4], esperado: '', estado: 'NO REPRODUCIDO', errores: [], turnos: [] }

        // Casos que no llegaron a correr o se cortaron sin dejar su resultado.
        if (!adjunto) {
            r.errores.push(result.status === 'skipped'
                ? 'No se ejecutó: falló un paso previo (por lo general el inicio de sesión).'
                : result.status === 'timedOut'
                    ? 'Se agotó el tiempo máximo de la prueba.'
                    : `Falló antes de empezar: ${sinColores(result.error?.message ?? 'error desconocido').split('\n')[0]}`)
        }
        // El estado lo decide la prueba (repeticiones, reglas y juez) y viene en
        // el adjunto; aquí ya no se fuerza PASADO, porque un caso NO EVALUADO
        // o NO REPRODUCIDO por dato vencido no debe aparecer como aprobado.

        // Las capturas se leen a memoria: van incrustadas, no se copian como archivos.
        const capturas = new Map<string, Buffer>()
        for (const a of result.attachments.filter(a => a.name.startsWith('captura:') && a.path)) {
            if (fs.existsSync(a.path!)) capturas.set(a.name.replace('captura:', ''), fs.readFileSync(a.path!))
        }
        this.ejecuciones.push({ resultado: r, fecha: new Date(), capturas })
    }

    async onEnd() {
        if (!this.ejecuciones.length) return
        fs.mkdirSync(CARPETA, { recursive: true })
        const historial: EntradaHistorial[] = fs.existsSync(HISTORIAL) ? JSON.parse(fs.readFileSync(HISTORIAL, 'utf8')) : []
        const navegador = await chromium.launch({ channel: 'chrome' })

        console.log('\n📁 Evidencia de los casos:')
        for (const e of this.ejecuciones) {
            const r = e.resultado
            const f = e.fecha
            const carpeta = `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())} ${dos(f.getHours())}.${dos(f.getMinutes())}.${dos(f.getSeconds())} · ${r.id} · ${r.estado}`
            const nombre = `${r.id} · ${r.estado}`
            const destino = path.join(CARPETA, carpeta)
            fs.mkdirSync(destino, { recursive: true })

            fs.writeFileSync(path.join(destino, `${nombre}.docx`), await documentoWord(e))
            // Datos en texto (pregunta, respuesta, esperado, juez) para «Redactar bug» del panel:
            // así no hay que volver a leer el PDF. Sin capturas (esas van solo en el Word/PDF).
            try {
                fs.writeFileSync(path.join(destino, `${nombre}.json`), JSON.stringify(r, (k, v) => k === 'captura' || k === 'capturaInicial' ? undefined : v, 2))
            } catch (err) { console.log(`  ⚠️  No se pudo guardar ${nombre}.json: ${err}`) }
            const pagina = await navegador.newPage()
            await pagina.setContent(paginaPdf(e), { waitUntil: 'load' })
            await pagina.pdf({ path: path.join(destino, `${nombre}.pdf`), format: 'A4', printBackground: true,
                margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' } })
            await pagina.close()

            // "archivo" es la ruta relativa sin extensión: el índice le suma .pdf / .docx.
            historial.push({ fecha: f.toISOString(), id: r.id, titulo: r.titulo, agente: r.agente, categoria: r.categoria, grupo: r.grupo, severidad: r.severidad, refSuite: r.refSuite, estado: r.estado, errores: r.errores, archivo: `${carpeta}/${nombre}`, nota: r.juez?.nota, repeticiones: lineaRepeticiones(r), juez: r.juez?.resumen, ...resumenDimensiones(r.juez, r) })
            console.log(`  ${EMOJI[r.estado]} ${r.id} → ${r.estado}${r.errores.length ? `: ${r.errores.join(' | ')}` : ''}`)
            console.log(`     📂 ${destino}`)
        }
        await navegador.close()

        fs.writeFileSync(HISTORIAL, JSON.stringify(historial, null, 2))
        fs.writeFileSync(path.join(CARPETA, 'Resultados.html'), paginaIndice(historial))
        console.log(`  📊 Índice de todas las ejecuciones: ${path.join(CARPETA, 'Resultados.html')}`)

        // El dashboard compartido NO se actualiza solo: se publica únicamente con
        // «npm run dashboard». Para volver a publicar al terminar cada corrida,
        // pon DASHBOARD_AUTO=1 en .env.local. Un fallo aquí no tumba el reporte.
        if (process.env.DASHBOARD_AUTO === '1') {
            try {
                const publicado = publicarDashboard(historial)
                if (publicado) console.log(`  🌐 Dashboard actualizado: ${publicado} (Drive lo sube en unos segundos)`)
            } catch (error) {
                console.log(`  ⚠️  No se pudo actualizar el dashboard: ${(error as Error).message}`)
            }
        } else {
            console.log('  🌐 Dashboard sin cambios. Para publicar estos resultados: npm run dashboard')
        }
    }

    printsToStdio() { return false }
}

// Ancho y alto de un JPG (marcador SOF), para incrustarlo en Word sin deformarlo.
function medidasJpg(img: Buffer): { ancho: number, alto: number } {
    let i = 2
    while (i < img.length) {
        const marcador = img[i + 1]
        const largo = img.readUInt16BE(i + 2)
        if (marcador >= 0xc0 && marcador <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marcador)) {
            return { alto: img.readUInt16BE(i + 5), ancho: img.readUInt16BE(i + 7) }
        }
        i += 2 + largo
    }
    return { ancho: 1366, alto: 633 }
}

function imagenWord(img: Buffer): Paragraph {
    const { ancho, alto } = medidasJpg(img)
    const anchoPagina = 620   // px que caben entre márgenes en A4
    return new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 200 },
        children: [new ImageRun({ type: 'jpg', data: img, transformation: { width: anchoPagina, height: Math.round(alto * anchoPagina / ancho) } })]
    })
}


// ---------- Evaluación en Word ----------
const COLOR_MARCA: Record<Marca, string | undefined> = { ok: COLOR['PASADO'], falla: COLOR['CON ERROR'], na: '5a6573', neutro: undefined }
const ANCHO_TABLA = 9600   // DXA que caben entre los márgenes de A4

function tablaWord(t: TablaEvaluacion): Table {
    const anchos = t.anchos.map(a => Math.round(a / 100 * ANCHO_TABLA))
    const borde = { style: BorderStyle.SINGLE, size: 4, color: 'c8d1dc' }
    const bordes = { top: borde, bottom: borde, left: borde, right: borde }
    const celda = (c: CeldaEvaluacion, i: number, cabecera = false) => new TableCell({
        width: { size: anchos[i], type: WidthType.DXA },
        borders: bordes,
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        ...(cabecera ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'e8eef7' } } : {}),
        children: [new Paragraph({ children: [new TextRun({
            text: c.marca && c.marca !== 'neutro' && !cabecera ? `${SIMBOLO[c.marca]} ${c.texto}` : c.texto,
            bold: cabecera, size: 18, color: cabecera ? undefined : COLOR_MARCA[c.marca ?? 'neutro']
        })] })]
    })
    return new Table({
        width: { size: ANCHO_TABLA, type: WidthType.DXA },
        columnWidths: anchos,
        rows: [
            new TableRow({ tableHeader: true, children: t.cabecera.map((h, i) => celda({ texto: h }, i, true)) }),
            ...t.filas.map(f => new TableRow({ children: f.map((c, i) => celda(c, i)) }))
        ]
    })
}

function evaluacionWord(e: Evaluacion): (Paragraph | Table)[] {
    const parrafo = (texto: string, opciones: { negrita?: boolean, color?: string, tam?: number, despues?: number } = {}) =>
        new Paragraph({ spacing: { after: opciones.despues ?? 80 }, children: [new TextRun({ text: texto, bold: opciones.negrita, color: opciones.color, size: opciones.tam })] })
    const salida: (Paragraph | Table)[] = [new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('⚖️ Evaluación: qué se evaluó y con cuánto pasó')] })]
    for (const l of e.lineas) salida.push(parrafo(l.marca && l.marca !== 'neutro' ? `${SIMBOLO[l.marca]} ${l.texto}` : l.texto, { negrita: l.negrita, color: COLOR_MARCA[l.marca ?? 'neutro'] }))
    for (const t of e.tablas) {
        salida.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(t.titulo)] }))
        if (t.nota) salida.push(parrafo(t.nota, { color: '5a6573', tam: 18 }))
        salida.push(tablaWord(t), parrafo('', { despues: 60 }))
    }
    if (e.resumen) salida.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun('Resumen del juez')] }), parrafo(`📝 ${e.resumen}`))
    e.pie.forEach((l, i) => salida.push(parrafo(l, { color: '5a6573', tam: 16, negrita: i === 0, despues: 20 })))
    return salida
}

export async function documentoWord({ resultado: r, fecha, capturas }: Ejecucion): Promise<Buffer> {
    const p = (texto: string, opciones: { negrita?: boolean, color?: string, tam?: number } = {}) =>
        new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: texto, bold: opciones.negrita, color: opciones.color, size: opciones.tam })] })
    const hijos: (Paragraph | Table)[] = [
        new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(`${r.id} · ${r.titulo}`)] }),
        p(`${r.agente} · ${r.categoria} · ejecutado el ${fecha.toLocaleString('es-SV')}`, { color: '5a6573' }),
        p(lineaTrazabilidad(r), { color: '5a6573' }),
        p(`Estado final: ${EMOJI[r.estado]} ${r.estado}`, { negrita: true, color: COLOR[r.estado], tam: 28 })
    ]
    if (r.errores.length) {
        hijos.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(r.estado === 'NO REPRODUCIDO' ? 'Por qué no se reprodujo' : r.estado === 'NO EVALUADO' ? 'Por qué no se pudo evaluar' : 'Errores encontrados')] }))
        r.errores.forEach(e => hijos.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun({ text: e, color: COLOR['CON ERROR'] })] })))
    }
    const funcional = esFuncional(r)
    hijos.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(funcional ? 'Resultado esperado' : 'Qué se espera del agente')] }), p(r.esperado || '—'))

    // Va antes de la conversación: es lo primero que se quiere saber del caso.
    hijos.push(...evaluacionWord(armarEvaluacion(r)))

    if (r.capturaInicial && capturas.has(r.capturaInicial)) {
        hijos.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('Chat abierto')] }), imagenWord(capturas.get(r.capturaInicial)!))
    }
    if (r.turnos.length) hijos.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(funcional ? 'Pasos ejecutados' : 'Conversación')] }))
    r.turnos.forEach((t, i) => {
        hijos.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(funcional ? `Paso ${i + 1} · tardó ${t.segundos} s` : `Turno ${i + 1} · respondió en ${t.segundos} s`)] }))
        hijos.push(p(funcional ? `▶ ${t.mensaje}` : `👤 Usuario: ${t.mensaje}`, { negrita: true }))
        hijos.push(p(funcional ? 'Observado:' : '🤖 Agente:', { negrita: true }))
        t.respuesta.split('\n').forEach(l => hijos.push(p(l)))
        t.verificaciones.forEach(v => hijos.push(new Paragraph({ bullet: { level: 0 }, children: [
            new TextRun({ text: `${v.ok ? '✅' : '❌'} ${v.regla}`, color: v.ok ? COLOR['PASADO'] : COLOR['CON ERROR'] })] })))
        for (const nombre of [t.captura, ...(t.capturasExtra ?? [])]) if (capturas.has(nombre)) hijos.push(imagenWord(capturas.get(nombre)!))
    })

    const documento = new Document({
        creator: 'Geminis QA',
        title: `${r.id} · ${r.estado}`,
        styles: { default: { document: { run: { font: 'Segoe UI', size: 21 } } } },
        sections: [{ children: hijos }]
    })
    return Packer.toBuffer(documento)
}

const ESTILOS = `
    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 13px; line-height: 1.5; color: #1f2933; background: #fff; max-width: 1000px; margin: 0 auto; padding: 16px }
    h1 { color: #0b3d91; font-size: 21px; margin: 0 0 4px } h2 { color: #0b3d91; font-size: 16px; margin-top: 22px; break-after: avoid }
    table { border-collapse: collapse; width: 100% } th, td { border: 1px solid #c8d1dc; padding: 6px 8px; text-align: left; vertical-align: top } th { background: #e8eef7 }
    .estado { display: inline-block; color: #fff; font-weight: 600; padding: 3px 12px; border-radius: 14px }
    .turno { border: 1px solid #c8d1dc; border-radius: 8px; padding: 10px 14px; margin: 12px 0; break-inside: avoid }
    .usuario { background: #f4f6f9; padding: 6px 10px; border-radius: 6px } .agente { white-space: pre-wrap; padding: 6px 10px; border-left: 3px solid #0b3d91 }
    img { width: 100%; border: 1px solid #c8d1dc; border-radius: 6px; margin-top: 6px }
    h3 { color: #0b3d91; font-size: 14px; margin: 14px 0 4px; break-after: avoid }
    .evaluacion p { margin: 4px 0 } .evaluacion table { margin-bottom: 6px; font-size: 12px } .escala { font-size: 11px; margin-top: 10px }
    .errores { background: #fef3f2; border: 1px solid #fecdca; border-radius: 8px; padding: 6px 14px } .meta { color: #5a6573 } a { color: #0b3d91 }
`
const insignia = (e: EstadoCaso) => `<span class="estado" style="background:#${COLOR[e]}">${EMOJI[e]} ${e}</span>`


// ---------- Evaluación en PDF (mismo contenido que en Word) ----------
function evaluacionHtml(e: Evaluacion): string {
    const color = (m?: Marca) => m && COLOR_MARCA[m] ? ` style="color:#${COLOR_MARCA[m]}"` : ''
    const texto = (c: CeldaEvaluacion) => html(c.marca && c.marca !== 'neutro' ? `${SIMBOLO[c.marca]} ${c.texto}` : c.texto)
    const lineas = e.lineas.map(l => `<p${color(l.marca)}>${l.negrita ? '<strong>' : ''}${texto(l)}${l.negrita ? '</strong>' : ''}</p>`).join('')
    const tablas = e.tablas.map(t => `<h3>${html(t.titulo)}</h3>${t.nota ? `<p class="meta">${html(t.nota)}</p>` : ''}
        <table><colgroup>${t.anchos.map(a => `<col style="width:${a}%">`).join('')}</colgroup>
        <tr>${t.cabecera.map(h => `<th>${html(h)}</th>`).join('')}</tr>
        ${t.filas.map(f => `<tr>${f.map(c => `<td${color(c.marca)}>${texto(c)}</td>`).join('')}</tr>`).join('')}</table>`).join('')
    const resumen = e.resumen ? `<h3>Resumen del juez</h3><p>📝 ${html(e.resumen)}</p>` : ''
    const pie = e.pie.length ? `<p class="meta escala"><strong>${html(e.pie[0])}</strong><br>${e.pie.slice(1).map(html).join('<br>')}</p>` : ''
    return `<h2>⚖️ Evaluación: qué se evaluó y con cuánto pasó</h2><div class="evaluacion">${lineas}${tablas}${resumen}${pie}</div>`
}

// HTML que Chrome imprime a PDF; las capturas van como data URI (incrustadas).
export function paginaPdf({ resultado: r, fecha, capturas }: Ejecucion): string {
    const img = (nombre?: string) => nombre && capturas.has(nombre)
        ? `<img src="data:image/jpeg;base64,${capturas.get(nombre)!.toString('base64')}">` : ''
    const errores = r.errores.length
        ? `<div class="errores"><strong>${r.estado === 'NO REPRODUCIDO' ? 'Por qué no se reprodujo' : r.estado === 'NO EVALUADO' ? 'Por qué no se pudo evaluar' : 'Errores encontrados'}:</strong><ul>${r.errores.map(e => `<li>${html(e)}</li>`).join('')}</ul></div>` : ''
    const f = esFuncional(r)
    const turnos = r.turnos.map((t, i) => `<div class="turno">
        <strong>${f ? 'Paso' : 'Turno'} ${i + 1}</strong> <span class="meta">· ${f ? 'tardó' : 'respondió en'} ${t.segundos} s</span>
        <p class="usuario">${f ? '▶' : '👤'} ${html(t.mensaje)}</p><div class="agente">${f ? 'Observado:' : '🤖'} ${html(t.respuesta)}</div>
        ${t.verificaciones.length ? `<ul>${t.verificaciones.map(v => `<li>${v.ok ? '✅' : '❌'} <code>${html(v.regla)}</code></li>`).join('')}</ul>` : ''}
        ${img(t.captura)}</div>`).join('')
    const juez = evaluacionHtml(armarEvaluacion(r))
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>${ESTILOS}</style></head><body>
<h1>${html(r.id)} · ${html(r.titulo)}</h1>
<p class="meta">${html(r.agente)} · ${html(r.categoria)} · ejecutado el ${fecha.toLocaleString('es-SV')}</p>
<p class="meta">${html(lineaTrazabilidad(r))}</p>
<p>${insignia(r.estado)}</p>${errores}
<h2>${f ? 'Resultado esperado' : 'Qué se espera del agente'}</h2><p>${html(r.esperado || '—')}</p>
${juez}
${r.capturaInicial ? `<h2>Chat abierto</h2>${img(r.capturaInicial)}` : ''}
${r.turnos.length ? `<h2>${f ? 'Pasos ejecutados' : 'Conversación'}</h2>${turnos}` : ''}
</body></html>`
}

// Índice con todas las ejecuciones (las más recientes primero) y enlaces a su Word y PDF.
export function paginaIndice(historial: EntradaHistorial[]): string {
    const filas = [...historial].sort((a, b) => b.fecha.localeCompare(a.fecha))
    const conteo = (e: EstadoCaso) => filas.filter(f => f.estado === e).length
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Resultados de pruebas</title><style>${ESTILOS}</style></head><body>
<h1>Resultados de pruebas · Geminis QA</h1>
<p class="meta">${filas.length} ejecuciones · ✅ ${conteo('PASADO')} pasadas · ❌ ${conteo('CON ERROR')} con error · 🔍 ${conteo('NO EVALUADO')} no evaluadas · ⚠️ ${conteo('NO REPRODUCIDO')} no reproducidas</p>
<table><tr><th>Fecha</th><th>Caso</th><th>Agente · Grupo · Severidad</th><th>Estado</th><th>Detalle</th><th>Evidencia</th></tr>
${filas.map(f => `<tr><td>${new Date(f.fecha).toLocaleString('es-SV')}</td>
<td><strong>${html(f.id)}</strong><br>${html(f.titulo)}</td>
<td>${html(f.agente)}<br><span class="meta">${html([f.grupo ?? f.categoria, f.severidad].filter(Boolean).join(' · '))}${f.refSuite ? `<br>${html(f.refSuite)}` : ''}</span></td>
<td>${insignia(f.estado)}${f.nota ? `<br><span class="meta">⚖️ Juez: ${f.nota}/5</span>` : ''}${f.repeticiones ? `<br><span class="meta">🔁 ${html(f.repeticiones)}</span>` : ''}</td><td>${f.errores.map(e => html(e)).join('<br>') || '—'}</td>
<td><a href="${encodeURI(f.archivo)}.pdf">PDF</a> · <a href="${encodeURI(f.archivo)}.docx">Word</a></td></tr>`).join('\n')}
</table></body></html>`
}

export default ReporteCasos
