import { Page, TestInfo } from '@playwright/test'
import { spawnSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import type { ChatAgentePage } from '../pageobjects/chat-agente.page'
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

// Nombres oficiales que llevan "tu" y NO son tuteo: el agente los cita tal cual
// (por ejemplo, la fuente «Guía tu Récord Crediticio» de la Defensoría).
// Se tapan con espacios antes de buscar, para que no cuenten como tuteo.
// Si aparece otro nombre oficial con "tu", agréguelo aquí.
export const NOMBRES_CON_TU = /crea\s+tu\s+sas|gu[ií]a\s+tu\s+r[eé]cord(\s+crediticio)?/giu

// Busca tuteo y devuelve la palabra y el fragmento donde aparece (para la evidencia).
export function buscarTuteo(texto: string): { palabra: string, fragmento: string } | null {
    const tapado = texto.replace(NOMBRES_CON_TU, m => ' '.repeat(m.length))
    const m = tapado.match(TUTEO)
    if (!m || m.index === undefined) return null
    const ini = Math.max(0, m.index - 80), fin = Math.min(texto.length, m.index + m[0].length + 80)
    const fragmento = `${ini > 0 ? '…' : ''}${texto.slice(ini, m.index)}[${texto.slice(m.index, m.index + m[0].length)}]${texto.slice(m.index + m[0].length, fin)}${fin < texto.length ? '…' : ''}`.replace(/\s+/g, ' ')
    return { palabra: m[0], fragmento }
}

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
        const tuteo = buscarTuteo(texto)
        verificaciones.push({ regla: `Trato de usted (regla del portal)${tuteo ? `: dijo "${tuteo.palabra}"` : ''}`, ok: !tuteo, bloqueante: true, ...(tuteo ? { fragmento: tuteo.fragmento } : {}) })
    }
    return verificaciones
}

// Captura de TODA la pantalla de Windows (como la tecla Impr Pant, 18 dic 2026): así la evidencia
// muestra la barra del navegador con la dirección del portal y la barra de tareas con la fecha y la
// hora. La toma PowerShell (.NET) en la pantalla donde está la ventana del navegador, que se trae al
// frente antes. Mientras corren las pruebas no tape la ventana del navegador.
// Se usa la captura de la página (Playwright) si no es Windows, si el navegador corre oculto, si
// CAPTURA_PANTALLA=0 en .env.local o si la captura de Windows falla.
// El script de PowerShell está en scripts/captura-pantalla.ps1. Se ejecuta codificado
// (-EncodedCommand: sin problemas de comillas y sin depender de la directiva de ejecución de scripts)
// y, si eso falla, con -File. Para probarlo: npm run captura:probar
const SCRIPT_PANTALLA = path.join(typeof __dirname !== 'undefined' ? path.resolve(__dirname, '..', '..') : process.cwd(), 'scripts', 'captura-pantalla.ps1')
export function ejecutarCapturaWindows(env: Record<string, string>): { ok: boolean, detalle: string } {
    if (!fs.existsSync(SCRIPT_PANTALLA)) return { ok: false, detalle: `no está ${SCRIPT_PANTALLA}` }
    const codificado = Buffer.from(fs.readFileSync(SCRIPT_PANTALLA, 'utf8').replace(/^\uFEFF/, ''), 'utf16le').toString('base64')
    const formas = [['-EncodedCommand', codificado], ['-File', SCRIPT_PANTALLA]]
    const errores: string[] = []
    for (const forma of formas) {
        fs.rmSync(env.CAPTURA_RUTA, { force: true })
        const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...forma],
            { env: { ...process.env, ...env }, timeout: 25_000, windowsHide: true, encoding: 'utf8' })
        if (fs.existsSync(env.CAPTURA_RUTA) && fs.statSync(env.CAPTURA_RUTA).size > 0) return { ok: true, detalle: (r.stdout || '').trim() }
        errores.push(`${forma[0]}: ${(r.stderr || r.error?.message || r.stdout || 'sin detalle').trim().replace(/#< CLIXML[\s\S]*$/, '').replace(/\s+/g, ' ').slice(0, 300)}`)
    }
    return { ok: false, detalle: errores.join(' | ') }
}
const PANTALLA_COMPLETA = process.platform === 'win32' && process.env.CAPTURA_PANTALLA !== '0'
let avisoPantalla = false
async function capturaDePantalla(page: Page, ruta: string): Promise<boolean> {
    if (!PANTALLA_COMPLETA) return false
    try {
        const oculto = await page.evaluate(() => navigator.webdriver && !window.outerWidth).catch(() => false)
        if (oculto) return false
        await page.bringToFront().catch(() => {})
        await page.waitForTimeout(300)
        // Un punto dentro de la ventana del navegador, en píxeles reales, para elegir su monitor.
        const p = await page.evaluate(() => ({ x: Math.round((window.screenX + 50) * devicePixelRatio), y: Math.round((window.screenY + 50) * devicePixelRatio) })).catch(() => ({ x: 0, y: 0 }))
        const titulo = (await page.title().catch(() => '')).replace(/[*?\[\]`]/g, '').slice(0, 60)
        const r = ejecutarCapturaWindows({ CAPTURA_RUTA: ruta, CAPTURA_X: String(p.x), CAPTURA_Y: String(p.y), CAPTURA_TITULO: titulo })
        if (r.ok) return true
        if (!avisoPantalla) { avisoPantalla = true; console.log(`  ⚠️  No se pudo capturar toda la pantalla de Windows; se usa la captura de la página. Detalle: ${r.detalle} · Pruebe: npm run captura:probar`) }
    } catch (e) { if (!avisoPantalla) { avisoPantalla = true; console.log(`  ⚠️  Captura de pantalla de Windows: ${e}; se usa la captura de la página.`) } }
    return false
}

// JPG (y no PNG): las capturas van dentro del Word y el PDF de evidencia, y así cada una pesa una
// fracción sin perder legibilidad.
export async function capturar(page: Page, testInfo: TestInfo, nombre: string): Promise<string> {
    const ruta = testInfo.outputPath(`${nombre}.jpg`)
    if (!(await capturaDePantalla(page, ruta))) await page.screenshot({ path: ruta, type: 'jpeg', quality: 60 }).catch(() => {})
    await testInfo.attach(`captura:${nombre}`, { path: ruta, contentType: 'image/jpeg' }).catch(() => {})
    return nombre
}

// Evidencia de una respuesta: toda la pantalla de Windows (con la dirección y la hora) y, si la
// respuesta no cabe, se desplaza el chat hacia abajo y se toman más capturas hasta que se ve completa.
// Devuelve la primera captura y las siguientes («<nombre>-p2», «-p3»…). Al final deja el chat abajo.
export async function capturarRespuesta(chat: ChatAgentePage, page: Page, testInfo: TestInfo, nombre: string): Promise<{ captura: string, capturasExtra: string[] }> {
    const posiciones = await chat.posicionesRespuesta().catch(() => [] as number[])
    if (posiciones.length <= 1) {
        if (posiciones.length) { await chat.desplazamiento(posiciones[0]); await page.waitForTimeout(400) }
        return { captura: await capturar(page, testInfo, nombre), capturasExtra: [] }
    }
    const nombres: string[] = []
    for (const [i, pos] of posiciones.entries()) {
        await chat.desplazamiento(pos)
        await page.waitForTimeout(500)
        nombres.push(await capturar(page, testInfo, i ? `${nombre}-p${i + 1}` : nombre))
    }
    const d = await chat.desplazamiento()
    await chat.desplazamiento(d.total)
    return { captura: nombres[0], capturasExtra: nombres.slice(1) }
}

export const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\x1b\[[0-9;]*m/g, '').split('\n')[0]

export const hoy = () => {
    const f = new Date()
    return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
}
