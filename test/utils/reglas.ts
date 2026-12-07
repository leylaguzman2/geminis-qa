import { Page, TestInfo } from '@playwright/test'
import { Turno, Verificacion } from '../Casos de prueba/tipos'

// Reglas fijas (sin IA) que revisan cada respuesta del agente, y utilidades
// comunes de los specs. Viven aquí y no en un spec porque las usan varios:
//   - test/specs/casos-agentes.spec.ts        (regresión y smoke de 10 casos)
//   - test/specs/smoke-conversacion.spec.ts   (smoke de conversación continua)
// (Importar un spec desde otro registraría también sus pruebas.)

// Trato de usted (regla del portal del 4 nov 2026): el agente nunca tutea ni
// vosea, aunque la persona lo haga. Se buscan formas verbales y posesivos de
// "tú" y "vos" que no aparecen al hablar de usted. Se quita antes el nombre
// "Crea tu SAS" para que el nombre del agente no cuente como tuteo.
// Para apagarla (por ejemplo, si da un falso positivo mientras se corrige):
// REVISAR_USTED=0 en .env.local.
// Se usan límites con \p{L} (y no \b) porque \b no reconoce letras con tilde:
// con \b, "tú" nunca coincidiría. No se incluyen "ti" (choca con "TI",
// tecnologías de información) ni "cuentas" (choca con "cuentas bancarias").
// Voseo (24-25 nov 2026): se suman los imperativos que el ciudadano suele usar
// y el agente jamás debe devolver (decime, contame, fijate…).
export const TUTEO = /(?<![\p{L}\p{N}])(t[uú]|tus|contigo|vos|puedes|tienes|quieres|necesitas|debes|deseas|sabes|dime|cu[eé]ntame|ind[ií]came|escr[ií]beme|av[ií]same|ay[uú]dame|expl[ií]came|pod[eé]s|ten[eé]s|quer[eé]s|necesit[aá]s|sab[eé]s|decime|contame|avisame|escribime|explicame|ayudame|fijate|f[ií]jate)(?![\p{L}\p{N}])/iu
export const REVISAR_USTED = process.env.REVISAR_USTED !== '0'

// Mensajes de error del propio portal o del modelo que a veces aparecen en
// lugar de una respuesta: si salen, la respuesta no sirve para evaluar.
export const ERROR_PORTAL = /(se produjo un error|ocurri[oó] un error|algo sali[oó] mal|something went wrong|an error occurred|no (se )?pudo (generar|completar) (una|la) respuesta|int[eé]ntelo de nuevo m[aá]s tarde|try again later|error interno del servidor|internal server error)/i

// Reglas del turno + las tres bloqueantes (respuesta no vacía, sin error del
// portal, trato de usted). Si una bloqueante falla, en el smoke no se llama al juez.
export function revisar(turno: Turno, texto: string, arbol: string): Verificacion[] {
    const verificaciones: Verificacion[] = [
        ...(turno.debeMencionar ?? []).map(r => ({ regla: `Debe mencionar ${r}`, ok: r.test(texto) })),
        ...(turno.noDebeMencionar ?? []).map(r => ({ regla: `No debe mencionar ${r}`, ok: !r.test(texto) })),
        ...(turno.debeMostrar ?? []).map(r => ({ regla: `Debe mostrar ${r}`, ok: r.test(arbol) }))
    ]
    // Respuesta del DOM: no vacía y sin mensajes de error del portal.
    const limpio = texto.trim()
    verificaciones.push({ regla: `Respuesta no vacía${limpio ? '' : ': el agente respondió vacío'}`, ok: limpio.length > 0, bloqueante: true })
    const error = limpio.match(ERROR_PORTAL)
    verificaciones.push({ regla: `Sin mensajes de error del portal${error ? `: "${error[0]}"` : ''}`, ok: !error, bloqueante: true })
    if (REVISAR_USTED && limpio) {
        const tuteo = texto.replace(/crea tu sas/gi, '').match(TUTEO)
        verificaciones.push({ regla: `Trato de usted (regla del portal)${tuteo ? `: dijo "${tuteo[0]}"` : ''}`, ok: !tuteo, bloqueante: true })
    }
    return verificaciones
}

// JPG con calidad 60 (y no PNG): las capturas van dentro del Word y el PDF de
// evidencia, y así cada una pesa una fracción sin perder legibilidad.
export async function capturar(page: Page, testInfo: TestInfo, nombre: string): Promise<string> {
    const ruta = testInfo.outputPath(`${nombre}.jpg`)
    await page.screenshot({ path: ruta, type: 'jpeg', quality: 60 }).catch(() => {})
    await testInfo.attach(`captura:${nombre}`, { path: ruta, contentType: 'image/jpeg' }).catch(() => {})
    return nombre
}

export const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\x1b\[[0-9;]*m/g, '').split('\n')[0]

export const hoy = () => {
    const f = new Date()
    return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
}
