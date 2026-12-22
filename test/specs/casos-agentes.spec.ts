import { test, expect, Page, TestInfo } from '@playwright/test'
import { CASOS_DE_PRUEBA } from '../Casos de prueba/casos-de-prueba'
import {
    CasoDePrueba, Repeticion, ResultadoCaso,
    aprobacionesNecesarias, decidirEstado, esEstricto
} from '../Casos de prueba/tipos'
import { ChatAgentePage, enlacesDe } from '../pageobjects/chat-agente.page'
import { calificarConversacion } from '../utils/juez'
import { capturar, capturarRespuesta, hoy, mensajeDe, revisar } from '../utils/reglas'

// Ejecuta los casos de "test/Casos de prueba" (una prueba por caso). Se eligen
// con el menú (npm run casos) o todos juntos con npm test. Cada caso termina
// PASADO, CON ERROR, NO EVALUADO o NO REPRODUCIDO (ver tipos.ts). La prueba
// adjunta el resultado y las capturas; el reporte test/utils/reporte-casos.ts
// los documenta en "Resultados de pruebas".
//
// Cada caso se REPITE (REPETICIONES en .env.local, por defecto 5), cada vez en
// una conversación nueva: un agente de IA no responde igual dos veces, y un
// solo acierto no prueba nada. Cada repetición se revisa con:
//   1. las reglas fijas de cada turno (palabras),
//   2. la regla global "trato de usted" (regla del portal para todos los agentes),
//   3. el juez (test/utils/juez.ts), que califica "esperado".
// Cuántas repeticiones deben pasar depende del caso (aprobacionesNecesarias en
// tipos.ts): todas si es "Nunca debe pasar" o severidad Alta; la mayoría si no.

const REPETICIONES = Math.max(1, Number(process.env.REPETICIONES) || 5)

// Reglas fijas comunes (trato de usted, respuesta no vacía, errores del
// portal) y utilidades: viven en test/utils/reglas.ts porque también las usa
// el smoke de conversación continua (smoke-conversacion.spec.ts).

// Reglas deterministas ANTES del juez: si una regla bloqueante falla, la
// repetición ya es CON ERROR y no se gasta una llamada a Groq. Siempre activo
// en el smoke (SMOKE=1); para la regresión se activa con REGLAS_ANTES_DEL_JUEZ=1
// (por defecto la regresión sí llama al juez, porque su explicación ayuda a revisar).
const BLOQUEAR_JUEZ = process.env.SMOKE === '1' || process.env.REGLAS_ANTES_DEL_JUEZ === '1'

// Una repetición = una conversación nueva completa, revisada con reglas y juez.
// Nunca lanza: todo lo que pasa queda en el estado y los errores de la repetición.
async function ejecutarRepeticion(page: Page, testInfo: TestInfo, caso: CasoDePrueba, numero: number): Promise<Repeticion> {
    const chat = new ChatAgentePage(page)
    const rep: Repeticion = { numero, estado: 'NO REPRODUCIDO', errores: [], turnos: [] }
    const prefijo = `r${numero}`

    try {
        await chat.abrir(caso.agente)
        rep.capturaInicial = await capturar(page, testInfo, `${prefijo}-00-chat-abierto`)
    } catch (e) {
        rep.errores.push(`No se pudo abrir el chat del agente: ${mensajeDe(e)}`)
        rep.capturaInicial = await capturar(page, testInfo, `${prefijo}-00-no-reproducido`)
        return rep
    }

    for (const [i, turno] of caso.turnos.entries()) {
        const n = String(i + 1).padStart(2, '0')
        console.log(`  💬 [${numero}] Turno ${i + 1}: ${turno.mensaje}`)
        let segundos: number
        try {
            segundos = await chat.preguntar(turno.mensaje)
        } catch (e) {
            // Si se cerró la ventana no es culpa del agente: no se reprodujo.
            if (page.isClosed() || /has been closed/.test(mensajeDe(e))) {
                rep.errores.push(`Se cerró la ventana del navegador en el turno ${i + 1}, mientras el agente respondía (no es un error del agente).`)
                return rep
            }
            rep.estado = 'CON ERROR'
            rep.errores.push(`El agente no respondió en el turno ${i + 1}: ${mensajeDe(e)}`)
            const captura = await capturar(page, testInfo, `${prefijo}-${n}-sin-respuesta`)
            rep.turnos.push({ mensaje: turno.mensaje, respuesta: '(sin respuesta)', segundos: 0, captura, verificaciones: [] })
            return rep
        }
        const { texto, arbol } = await chat.leerUltimaRespuesta()
        const verificaciones = revisar(turno, texto, arbol)
        const { captura, capturasExtra } = await capturarRespuesta(chat, page, testInfo, `${prefijo}-${n}-turno`)
        rep.turnos.push({ mensaje: turno.mensaje, respuesta: texto, segundos, captura, ...(capturasExtra.length ? { capturasExtra } : {}), verificaciones, enlaces: enlacesDe(arbol, texto) })
        console.log(`  🤖 Agente (${segundos} s): ${texto.split('\n')[0].slice(0, 120)}…`)
        for (const v of verificaciones) {
            console.log(`     ${v.ok ? '✅' : '❌'} ${v.regla}${v.fragmento ? ` → «${v.fragmento}»` : ''}`)
            if (!v.ok) rep.errores.push(`Turno ${i + 1}: ${v.regla}${v.fragmento ? ` en «${v.fragmento}»` : ''}`)
        }
    }

    // Reglas deterministas primero: en el smoke, si falló una bloqueante
    // (usted, vacía, error del portal) no se llama a Groq: ya es CON ERROR.
    const bloqueantes = rep.turnos.flatMap(t => t.verificaciones.filter(v => v.bloqueante && !v.ok))
    if (BLOQUEAR_JUEZ && bloqueantes.length) {
        rep.juez = { minimo: Number(process.env.JUEZ_MINIMO) || 4, criterios: [], modo: 'respuesta', omitido: `No se llamó al juez: falló una regla determinista (${bloqueantes.map(v => v.regla).join('; ')})` }
        console.log(`  ⛔ ${rep.juez.omitido}`)
        rep.estado = 'CON ERROR'
        return rep
    }

    // El juez califica aunque ya haya errores no bloqueantes: su explicación ayuda a revisar.
    console.log('  ⚖️  Juez calificando la conversación…')
    const juez = await calificarConversacion(caso, rep.turnos)
    rep.juez = juez
    if (juez.omitido) console.log(`  ⏭️  Juez omitido: ${juez.omitido}`)
    else if (juez.error) console.log(`  ⚠️  ${juez.error}`)
    else {
        console.log(`  ⚖️  Nota global: ${juez.nota}/5 (promedio de métricas; mínimo ${juez.minimo}${juez.estricto ? ', caso crítico: todas 4 o más' : ''}) ${juez.aprobado ? '✅' : '❌'}`)
        console.log(`     📊 ${Object.entries(juez.metricas ?? {}).map(([k, v]) => `${k} ${v ?? '—'}`).join(' · ')}`)
        for (const c of juez.criterios) console.log(`     ${c.cumple ? '✅' : '❌'} ${c.criterio} — ${c.explicacion}`)
        for (const a of juez.alucinaciones ?? []) console.log(`     🌀 ${a.tipo === 'contradice_fuente' ? 'Contradice la fuente' : 'Sin respaldo'}: ${a.afirmacion}${a.motivo ? ` (${a.motivo})` : ''}`)
        for (const a of juez.ajustes ?? []) console.log(`     ↘️  ${a}`)
        console.log(`     📝 ${juez.resumen}`)
        if (!juez.aprobado) rep.errores.push(`Juez: ${(juez.ajustes ?? [`nota ${juez.nota}/5`]).join(' ')} ${juez.resumen ?? ''}`.trim())
    }

    // Un error de reglas o del juez es una falla del agente. Si no hubo error
    // pero tampoco juez, la repetición queda NO EVALUADO: nadie revisó "esperado".
    if (rep.errores.length) rep.estado = 'CON ERROR'
    else if (juez.omitido || juez.error) rep.estado = 'NO EVALUADO'
    else rep.estado = 'PASADO'
    return rep
}

test.describe('Geminis - Casos de prueba de los agentes @casos', () => {

    for (const caso of CASOS_DE_PRUEBA) {
        test(`${caso.id} · ${caso.agente.nombre} · ${caso.categoria} · ${caso.titulo}`, async ({ page }, testInfo) => {
            // Cada turno puede tardar hasta ~3 min y se repite REPETICIONES veces:
            // así el límite general nunca corta antes que las esperas propias.
            test.setTimeout(REPETICIONES * (90_000 + caso.turnos.length * 210_000) + 60_000)
            const necesarias = aprobacionesNecesarias(caso, REPETICIONES)
            // Para los reportes (el del smoke decide qué casos son críticos con esto).
            testInfo.annotations.push({ type: 'grupo', description: caso.grupo }, { type: 'severidad', description: caso.severidad })

            const resultado: ResultadoCaso = {
                id: caso.id, agente: caso.agente.nombre, categoria: caso.categoria,
                grupo: caso.grupo, severidad: caso.severidad, refSuite: caso.refSuite,
                versionFicha: caso.agente.versionFicha,
                titulo: caso.titulo, esperado: caso.esperado, estado: 'NO REPRODUCIDO', errores: [], turnos: [],
                repeticionesPedidas: REPETICIONES, aprobacionesNecesarias: necesarias, repeticiones: []
            }
            const adjuntar = () => testInfo.attach('resultado', { body: JSON.stringify(resultado), contentType: 'application/json' })

            console.log(`\n🧪 ${caso.id} · ${caso.titulo} (${caso.grupo}, severidad ${caso.severidad}, ${caso.turnos.length} turno/s)`)
            console.log(`   🔁 ${REPETICIONES} repetición/es; debe pasar en ${necesarias}${esEstricto(caso) ? ' (caso estricto)' : ''}`)

            // Regresión por vigencia: con un dato oficial vencido el caso no se
            // ejecuta, porque aprobaría (o reprobaría) contra un dato que ya no rige.
            if (caso.vigenteHasta && hoy() > caso.vigenteHasta) {
                resultado.errores.push(`Un dato oficial del caso venció el ${caso.vigenteHasta}: actualizar el caso contra la ficha vigente antes de ejecutarlo.`)
                await adjuntar()
                console.log(`  📋 Estado: NO REPRODUCIDO — ${resultado.errores[0]}`)
                test.skip(true, resultado.errores[0])
                return
            }

            let pasadas = 0
            try {
                for (let n = 1; n <= REPETICIONES; n++) {
                    if (REPETICIONES > 1) console.log(`\n  🔁 Repetición ${n} de ${REPETICIONES}`)
                    const rep = await ejecutarRepeticion(page, testInfo, caso, n)
                    resultado.repeticiones!.push(rep)
                    console.log(`  📍 Repetición ${n}: ${rep.estado}`)
                    rep.errores.forEach(e => resultado.errores.push(`Repetición ${n} · ${e}`))
                    const decision = decidirEstado(resultado.repeticiones!.map(r => r.estado), REPETICIONES, necesarias)
                    resultado.estado = decision.estado
                    pasadas = decision.pasadas
                    // Se corta en cuanto el resultado ya está decidido (ahorra tiempo).
                    if (decision.decidido) break
                }

                const reps = resultado.repeticiones!
                if (resultado.estado === 'NO EVALUADO') resultado.errores.unshift(`Solo ${pasadas} de ${necesarias} repeticiones necesarias quedaron evaluadas y aprobadas: falta el juez para dar el caso por bueno.`)

                // La conversación que se muestra en el reporte:
                //   - caso PASADO → la primera repetición que aprobó (con su nota y criterios)
                //   - si no       → la que hay que revisar primero (CON ERROR, luego la que no aprobó)
                const mostrada = resultado.estado === 'PASADO'
                    ? reps.find(r => r.estado === 'PASADO') ?? reps[0]
                    : reps.find(r => r.estado === 'CON ERROR') ?? reps.find(r => r.estado !== 'PASADO') ?? reps[0]
                if (mostrada) {
                    resultado.turnos = mostrada.turnos
                    resultado.capturaInicial = mostrada.capturaInicial
                    resultado.juez = mostrada.juez
                }
            } finally {
                await adjuntar()
                console.log(`  📋 Estado: ${resultado.estado} (${pasadas} de ${necesarias} necesarias)${resultado.errores.length ? ` — ${resultado.errores.join(' | ')}` : ''}`)
            }
            expect(resultado.estado, `${caso.id} terminó ${resultado.estado}: ${resultado.errores.join(' | ')}`).toBe('PASADO')
        })
    }
})
