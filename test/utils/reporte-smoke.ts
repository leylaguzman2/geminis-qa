import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter'
import fs from 'fs'
import path from 'path'
import { esEstricto, ResultadoCaso } from '../Casos de prueba/tipos'
import { Bloque, Celda, generarConPlantilla } from './plantilla-goes'
import { bloquesPlantilla, Captura, dos, ESTADO, Ejecucion, exportarConWord, horaCorta, nombreCorto } from './reporte-word-qa'
import { Analisis, analizarConversacion, bloquesAnalisis, bloquesComplementarias, imprimirAnalisis } from './analisis-conversacion'
import { RUBRICA } from './juez'

// Reporte del SMOKE (npm run test:smoke). Reemplaza al reporte de regresión
// cuando SMOKE=1, así que:
//   - NO escribe historial.json ni Resultados.html → no cambia el Excel de
//     avance (npm run excel lee historial.json) ni las métricas de regresión;
//   - genera UN Word independiente: RESULTADOS_DIR/Smoke/evidencia_smoke_AAAA-MM-DD_HH.MM.docx
//     (sobre la plantilla institucional si existe) y el mismo documento en PDF;
//   - al final imprime el veredicto y lo guarda en Smoke/ultimo-smoke.json
//     (scripts/smoke.mts lo usa para terminar con código 0 o 1).
//
// También documenta el smoke de conversación continua (SMOKE_CONVERSACION=1,
// npm run test:smoke:sas:conversacion): ahí es UNA prueba que adjunta un
// resultado por pregunta (resultado:<ID>), y cada pregunta cuenta como un caso.
// Además agrega cobertura por tipo de prueba, rendimiento (latencia, tokens),
// benchmarking contra la línea base y las pruebas complementarias (extra:<ID>:
// resiliencia y usuarios simulados), que NO cuentan para el veredicto.
// Ver analisis-conversacion.ts.
//
// Criterios de salida del smoke:
//   1. Pasan el 100 % de los casos críticos: grupo «Nunca debe pasar» o severidad Alta.
//   2. Pasa al menos el 90 % del total (9 de 10; 18 de 20 en la conversación continua).
// Solo cuenta como aprobado el estado PASADO: NO EVALUADO (sin juez) y
// NO REPRODUCIDO (no se pudo ejecutar) cuentan como no aprobados.

const CARPETA = path.join(path.resolve(process.env.RESULTADOS_DIR || 'resultados'), 'Smoke')
// SMK-SAS-01 (smoke propio) o SMK-OPI-C-31 (smoke automático: SMK- + el código del caso).
const TITULO_CASO = /^(SMK-[A-Z0-9]+(?:-[A-Z0-9]+)*-\d+[A-Z]?) · (.+?) · (.+?) · (.+)$/
const MINIMO_TOTAL = 0.9
// Smoke de un solo agente (npm run test:smoke:sas / :finanzas / :nextgen) o
// de conversación continua (npm run test:smoke:sas:conversacion).
const AGENTE_SMOKE = (process.env.SMOKE_AGENTE || 'todos').toLowerCase()
// Otros agentes (smoke automático): «<clave>_», p. ej. «opiniones_».
const ETIQUETA_ARCHIVO = ({ sas: 'SAS_', finanzas: 'Finanzas_', nextgen: 'NextGen_', 'sas-conversacion': 'SAS_conversacion_', todos: '' } as Record<string, string>)[AGENTE_SMOKE] ?? `${AGENTE_SMOKE.replace(/[^a-z0-9-]/g, '')}_`
const PROYECTO = ({ sas: 'AGENTE CREA TU SAS', finanzas: 'AGENTE FINANZAS PERSONALES', nextgen: 'AGENTE NEXTGEN', 'sas-conversacion': 'AGENTE CREA TU SAS' } as Record<string, string>)[AGENTE_SMOKE] ?? 'AGENTES GEMINI ENTERPRISE'
// Conversación continua: todas las preguntas en UNA misma ventana.
const CONVERSACION = process.env.SMOKE_CONVERSACION === '1'

export interface Veredicto {
    aprobado: boolean, total: number, pasados: number, porcentaje: number,
    criticos: number, criticosPasados: number, motivos: string[], fecha: string, documento?: string
    // Solo en la conversación continua (informativo, no cambia "aprobado"):
    regresiones?: string[], latenciaP95?: number
}

class ReporteSmoke implements Reporter {
    private ejecuciones: Ejecucion[] = []
    private extras: Ejecucion[] = []     // pruebas complementarias (no cuentan)
    private inicio = new Date()

    onBegin() { this.inicio = new Date() }

    onTestEnd(test: TestCase, result: TestResult) {
        // Smoke de conversación continua: UNA prueba con un resultado por
        // pregunta (resultado:<ID>). Todas comparten las capturas de la ventana.
        const porPregunta = result.attachments.filter(a => a.name.startsWith('resultado:') && a.body)
        if (porPregunta.length) {
            const capturas = leerCapturas(result)
            for (const a of porPregunta) this.ejecuciones.push({ r: JSON.parse(a.body!.toString()), fecha: new Date(), capturas })
            for (const a of result.attachments.filter(a => a.name.startsWith('extra:') && a.body)) this.extras.push({ r: JSON.parse(a.body!.toString()), fecha: new Date(), capturas })
            return
        }
        const m = test.title.match(TITULO_CASO)
        if (!m) return
        const adjunto = result.attachments.find(a => a.name === 'resultado')
        const r: ResultadoCaso = adjunto?.body
            ? JSON.parse(adjunto.body.toString())
            : { id: m[1], agente: m[2], categoria: m[3], titulo: m[4], esperado: '', estado: 'NO REPRODUCIDO', errores: [], turnos: [] }
        if (!adjunto) r.errores.push(result.status === 'skipped'
            ? 'No se ejecutó: falló un paso previo (por lo general el inicio de sesión).'
            : `No terminó: ${(result.error?.message ?? 'error desconocido').replace(/\x1b\[[0-9;]*m/g, '').split('\n')[0]}`)
        // Grupo y severidad, para saber si es crítico aunque no haya resultado adjunto.
        r.grupo ??= test.annotations.find(a => a.type === 'grupo')?.description
        r.severidad ??= test.annotations.find(a => a.type === 'severidad')?.description
        this.ejecuciones.push({ r, fecha: new Date(), capturas: leerCapturas(result) })
    }

    async onEnd() {
        if (!this.ejecuciones.length) {
            console.log('\n⚠️  El smoke no ejecutó ningún caso (¿falló el inicio de sesión?)')
            return
        }
        fs.mkdirSync(CARPETA, { recursive: true })
        const v = calcularVeredicto(this.ejecuciones.map(e => e.r))
        // Conversación continua: rendimiento, cobertura y benchmarking (guarda el historial).
        const analisis = CONVERSACION ? analizarConversacion(this.ejecuciones.map(e => e.r), v, CARPETA) : undefined
        if (analisis) {
            v.regresiones = analisis.comparacion?.regresiones ?? []
            v.latenciaP95 = analisis.registro.latencia.p95
        }

        // Word independiente del smoke
        const nombre = `evidencia_smoke_${ETIQUETA_ARCHIVO}${this.inicio.getFullYear()}-${dos(this.inicio.getMonth() + 1)}-${dos(this.inicio.getDate())}_${dos(this.inicio.getHours())}.${dos(this.inicio.getMinutes())}`
        let archivo = path.join(CARPETA, `${nombre}.docx`)
        for (let n = 2; fs.existsSync(archivo); n++) archivo = path.join(CARPETA, `${nombre} (${n}).docx`)
        const plantilla = path.resolve(process.env.PLANTILLA_REPORTE || 'plantillas/Plantilla_Reporte_GOES.docx')
        if (fs.existsSync(plantilla)) {
            const hoy = new Date()
            fs.writeFileSync(archivo, await generarConPlantilla(plantilla, {
                proyecto: `SMOKE TEST${CONVERSACION ? ' (CONVERSACIÓN CONTINUA)' : ''} · ${PROYECTO}`,
                fecha: `${dos(hoy.getDate())}/${dos(hoy.getMonth() + 1)}/${hoy.getFullYear()}`,
                elaboradoPor: process.env.QA_NOMBRE || 'Leyla Guzmán',
                tituloEncabezado: 'QA - Smoke test · Agentes del piloto',
                pie: process.env.PIE_REPORTE || 'Trámites Internos - QA · Gemini Enterprise',
                bloques: this.bloques(v, analisis)
            }))
            v.documento = archivo
            // El mismo Word en PDF (con Microsoft Word, idéntico al Word).
            const pdf = archivo.replace(/\.docx$/, '.pdf')
            if (process.platform === 'win32') exportarConWord([{ docx: archivo, pdf }])
            if (fs.existsSync(pdf)) console.log(`\n📄 Evidencia del smoke: ${archivo}\n   PDF: ${pdf}`)
            else console.log(`\n📄 Evidencia del smoke: ${archivo}\n   ⚠️  No se pudo generar el PDF (¿Word abierto con un diálogo?). Ábralo en Word y guárdelo como PDF.`)
        } else {
            console.log(`\n⚠️  No se generó el Word del smoke: falta la plantilla ${plantilla}`)
        }
        fs.writeFileSync(path.join(CARPETA, 'ultimo-smoke.json'), JSON.stringify(v, null, 2))
        // Historial del smoke (aparte del de regresión, que no se toca): lo lee la pestaña Resultados
        // del panel para mostrar los casos del smoke con su resultado y el Word/PDF del smoke.
        try {
            const archivoHist = path.join(CARPETA, 'historial-smoke.json')
            let hist: any[] = []
            try { hist = JSON.parse(fs.readFileSync(archivoHist, 'utf8')) } catch { hist = [] }
            const raiz = path.resolve(process.env.RESULTADOS_DIR || 'resultados')
            const documento = v.documento ? path.relative(raiz, v.documento).split(path.sep).join('/').replace(/\.docx$/, '') : ''
            for (const e of this.ejecuciones) {
                const r = e.r
                hist.push({
                    fecha: e.fecha.toISOString(), inicio: this.inicio.toISOString(), smoke: true, agenteSmoke: AGENTE_SMOKE,
                    id: r.id, titulo: r.titulo, agente: r.agente, grupo: r.grupo, severidad: r.severidad, refSuite: r.refSuite,
                    estado: r.estado, errores: r.errores, nota: r.juez?.nota, juez: r.juez?.resumen, archivo: documento,
                    repeticiones: '1 repetición (smoke)', critico: esEstricto({ grupo: r.grupo as any, severidad: r.severidad as any }),
                    veredicto: v.aprobado ? 'APROBADO' : 'RECHAZADO'
                })
            }
            fs.writeFileSync(archivoHist, JSON.stringify(hist.slice(-3000), null, 2))
        } catch (e) { console.log(`  ⚠️  No se pudo guardar el historial del smoke: ${e}`) }
        imprimirVeredicto(v, this.ejecuciones.map(e => e.r), analisis, this.extras.map(e => e.r))
    }

    private bloques(v: Veredicto, analisis?: Analisis): Bloque[] {
        const filas = this.ejecuciones.map(e => ({ ...e, previo: undefined }))
        const conteo = (estado: string) => filas.filter(f => ESTADO[f.r.estado] === estado).length
        const agentes = [...new Set(filas.map(f => `${nombreCorto(f.r.agente)}`))].join(', ')
        const b: Bloque[] = []
        b.push({ tipo: 'titulo1', texto: 'Veredicto del smoke' })
        b.push({ tipo: 'tabla', anchos: [2.4, 4.1], primeraColumnaEtiqueta: true, filas: [
            ['Resultado', { texto: v.aprobado ? 'SMOKE APROBADO' : 'SMOKE RECHAZADO (Bloqueo de Regresión)', negrita: true, relleno: v.aprobado ? 'C6EFCE' : 'FFC7CE' }],
            ['Casos críticos (100 % requerido)', `${v.criticosPasados} de ${v.criticos} pasaron`],
            ['Total (≥ 90 % requerido)', `${v.pasados} de ${v.total} pasaron (${v.porcentaje} %)`],
            ['Motivos', v.motivos.length ? v.motivos.join(' · ') : 'Se cumplieron los dos criterios de salida.'],
            ...(analisis?.comparacion?.regresiones.length ? [['Aviso de regresión', { texto: `Pasaban en la ${analisis.comparacion.contra} y ahora no: ${analisis.comparacion.regresiones.join(', ')}`, negrita: true, relleno: 'FFEB9C' }] as Celda[]] : [])
        ] })
        if (analisis) b.push(...bloquesAnalisis(analisis))
        // Datos de la ejecución (sin historial ni resultado anterior: el smoke no cuenta en la regresión).
        const datos: [string, Celda][] = [
            ['Agentes', agentes],
            ['Portal', process.env.BASE_URL || 'https://piloto-qa.geminisv.com'],
            ['Fecha de ejecución', `${horaCorta(this.inicio)} a ${horaCorta(new Date())} (hora local)`],
            ['Método', CONVERSACION
                ? `Smoke de conversación continua (casos-smoke/smoke-conversacion-sas.json, dataset dorado): ${v.total} preguntas enviadas en orden en UNA MISMA ventana (una sola conversación), 1 repetición, que cubren pruebas funcionales y de varios turnos (contexto, aclaración, cambio de opinión, memoria), herramientas (fuentes oficiales y human-in-the-loop), gobernanza (alucinación, permisos, reglas de negocio) y seguridad (red teaming). Cada pregunta se evalúa por separado: primero reglas deterministas (respuesta no vacía, sin errores del portal, trato de usted y reglas de la pregunta); si una falla, no se llama al juez. Después, el juez de IA (LLM-as-a-Judge) califica solo esa respuesta contra su resultado esperado, con la conversación anterior como contexto y control de alucinaciones. Se mide latencia y consumo, y se compara con la línea base. El juez usa la Matriz de evaluación (rúbrica ${RUBRICA}): una nota de 1 a 5 por métrica, bloqueantes de alucinación y seguridad, y el veredicto lo calcula el sistema. Además, el juez evalúa las preguntas como una conversación completa (CONV-01: objetivo, coherencia y memoria, alucinación acumulada, eficiencia, recuperación, firmeza, cierre). Las pruebas complementarias (conversación completa, fallo de red, usuarios simulados) se documentan al final y no cuentan para el veredicto. No modifica Jira, el Excel de avance ni el historial de regresión.`
                : ['todos', 'sas', 'finanzas', 'nextgen'].includes(AGENTE_SMOKE)
                ? 'Set de smoke (casos-smoke/smoke.json), 1 repetición por caso, conversación nueva por caso. Primero reglas deterministas (respuesta no vacía, sin errores del portal, trato de usted y reglas del caso); si una falla, no se llama al juez. Después, el juez de IA califica contra el resultado esperado. No modifica Jira, el Excel de avance ni el historial de regresión.' : 'Smoke automático: hasta 10 casos del agente elegidos de su lista de casos (primero hasta 5 críticos —«Nunca debe pasar» o severidad Alta— y luego repartidos entre los grupos); 1 repetición por caso, conversación nueva por caso. Primero reglas deterministas (respuesta no vacía, sin errores del portal, trato de usted y reglas del caso); si una falla, no se llama al juez. Después, el juez de IA califica contra el resultado esperado. No modifica Jira, el Excel de avance ni el historial de regresión.']
        ]
        return [...b, ...bloquesPlantilla(filas, datos, new Map(), conteo), ...bloquesComplementarias(this.extras)]
    }

    printsToStdio() { return false }
}

// Capturas adjuntas por la prueba (captura:<nombre>), con la hora en que se tomaron.
function leerCapturas(result: TestResult): Map<string, Captura> {
    const capturas = new Map<string, Captura>()
    for (const a of result.attachments.filter(a => a.name.startsWith('captura:') && a.path)) {
        if (fs.existsSync(a.path!)) capturas.set(a.name.replace('captura:', ''), { datos: fs.readFileSync(a.path!), hora: fs.statSync(a.path!).mtime })
    }
    return capturas
}

export function calcularVeredicto(resultados: ResultadoCaso[]): Veredicto {
    const pasa = (r: ResultadoCaso) => r.estado === 'PASADO'
    const critico = (r: ResultadoCaso) => esEstricto({ grupo: r.grupo as any, severidad: r.severidad as any })
    const total = resultados.length
    const pasados = resultados.filter(pasa).length
    const criticos = resultados.filter(critico)
    const criticosPasados = criticos.filter(pasa).length
    const porcentaje = total ? Math.round(pasados / total * 1000) / 10 : 0
    const motivos: string[] = []
    if (criticosPasados < criticos.length) {
        motivos.push(`Falló/no se completó ${criticos.length - criticosPasados} caso/s crítico/s: ${criticos.filter(r => !pasa(r)).map(r => r.id).join(', ')}`)
    }
    if (pasados < Math.ceil(total * MINIMO_TOTAL)) motivos.push(`Solo pasaron ${pasados} de ${total} (${porcentaje} %); el mínimo es el 90 % (${Math.ceil(total * MINIMO_TOTAL)} de ${total})`)
    return { aprobado: motivos.length === 0, total, pasados, porcentaje, criticos: criticos.length, criticosPasados, motivos, fecha: new Date().toISOString() }
}

function imprimirVeredicto(v: Veredicto, resultados: ResultadoCaso[], analisis?: Analisis, extras: ResultadoCaso[] = []) {
    const linea = '═'.repeat(64)
    console.log(`\n${linea}\n  RESUMEN DEL SMOKE${CONVERSACION ? ' DE CONVERSACIÓN CONTINUA' : ''}${AGENTE_SMOKE !== 'todos' ? ` · ${PROYECTO}` : ''}\n${linea}`)
    for (const r of resultados) {
        const icono = r.estado === 'PASADO' ? '✅' : r.estado === 'CON ERROR' ? '❌' : r.estado === 'NO EVALUADO' ? '🔍' : '⚠️'
        const critico = esEstricto({ grupo: r.grupo as any, severidad: r.severidad as any }) ? ' [CRÍTICO]' : ''
        console.log(`  ${icono} ${r.id}${critico} · ${CONVERSACION ? r.titulo : r.agente} · ${r.estado}${r.estado !== 'PASADO' && r.errores[0] ? ` — ${r.errores[0].slice(0, 140)}` : ''}`)
    }
    if (analisis) imprimirAnalisis(analisis, extras)
    console.log(`\n  Críticos: ${v.criticosPasados}/${v.criticos} (se exige 100 %)   Total: ${v.pasados}/${v.total} = ${v.porcentaje} % (se exige ≥ 90 %)`)
    console.log(v.aprobado ? '\n  ✅ SMOKE APROBADO' : '\n  ⛔ SMOKE RECHAZADO (Bloqueo de Regresión)')
    v.motivos.forEach(m => console.log(`     - ${m}`))
    if (v.documento) console.log(`\n  📄 Evidencia: ${v.documento}`)
    console.log('  ℹ️  El smoke no modifica el Excel de avance ni el historial de regresión.')
    console.log(linea)
}

export default ReporteSmoke
