import { test, Page, BrowserContext } from '@playwright/test'
import fs from 'fs'
import { ARCHIVO_INFO_SESION, ARCHIVO_SESION, CID_APP, ENTRADA, HOST_APP, URL_AGENTES } from '../utils/sesion'

// Inicio de sesión automático.
//   - piloto-qa.geminisv.com (actual): formulario Keycloak en sso-godi-qa.geminisv.com
//     ("Correo institucional" + "Contraseña" + "Iniciar sesión").
//   - Piloto antiguo: Google (correo + contraseña + aviso en el celular) y luego
//     el botón "Inicia sesión como ..." dentro de un iframe. Se deja por si vuelve.
// Al terminar, la app abre en vertexaisearch.cloud.google (instancia CID_APP).
//
// Corre antes de las pruebas de los agentes (dependencia en playwright.config.ts):
//   - Si la sesión guardada sigue vigente, entra directo y no pide nada.
//   - Si expiró, escribe correo y contraseña de .env.local (GOOGLE_EMAIL / GOOGLE_PASSWORD).
//   - Si el login de QA (Keycloak) rechaza los datos, se piden de nuevo en la ventana: la persona
//     los escribe a mano. Máximo INTENTOS_LOGIN intentos (2); si el último también falla, se detiene
//     la ejecución (Keycloak bloquea la cuenta 15 min tras 5 fallos seguidos).
// Correr solo el login con: npm run auth
const EMAIL = process.env.GOOGLE_EMAIL || ''
const PASSWORD = process.env.GOOGLE_PASSWORD || ''
const INTENTOS_LOGIN = 2
// Mensaje de error de Keycloak (mismos selectores que test/pageobjects/login-portal.page.ts).
const ERROR_KC = '#input-error, #input-error-username, #input-error-password, #input-error-container-username, #input-error-container-password, .pf-v5-c-alert.pf-m-danger, .pf-v5-c-alert.pf-m-warning, .alert-error, .kc-feedback-text'

test('Iniciar sesión y guardar la sesión', async ({ page, context }) => {
    await page.goto(URL_AGENTES)
    await page.waitForLoadState('domcontentloaded')

    if (enLaApp(page)) {
        console.log('✅ La sesión guardada sigue vigente: no hace falta iniciar sesión')
    } else {
        if (!EMAIL || !PASSWORD) {
            console.log('⚠️  Falta GOOGLE_EMAIL o GOOGLE_PASSWORD en .env.local: escribe tus datos a mano en la ventana.')
        }
        // Sin sesión guardada, la página de agentes manda a "Acceder con
        // proveedor" (Google Cloud), que pide un dato que solo tiene el
        // administrador. La entrada correcta es el piloto: ya sabe cuál es el
        // proveedor y lleva a su login.
        // Se borran antes las cookies: si quedaban de otro portal (el piloto
        // antiguo), Google mostraba «Elegir una cuenta» con la sesión vieja.
        await context.clearCookies()
        console.log(`  🚪 Sin sesión vigente para este portal: se entra limpio por ${ENTRADA}`)
        await page.goto(ENTRADA)
        await page.waitForLoadState('domcontentloaded')
        await completarLogin(context)
    }

    fs.mkdirSync('auth', { recursive: true })
    await context.storageState({ path: ARCHIVO_SESION })
    // De qué portal e instancia es esta sesión (playwright.config.ts lo revisa
    // para no reutilizar una sesión de otro portal).
    fs.writeFileSync(ARCHIVO_INFO_SESION, JSON.stringify({ entrada: ENTRADA, cid: CID_APP, guardada: new Date().toISOString() }, null, 2))
    console.log(`💾 Sesión de ${ENTRADA} guardada en ${ARCHIVO_SESION}`)
})

function enLaApp(page: Page): boolean {
    // Mismo dominio para todas las instancias: hay que revisar también el cid,
    // si no, una sesión del piloto antiguo pasaría como vigente.
    const url = new URL(page.url())
    return url.hostname === HOST_APP && url.pathname.includes(`/cid/${CID_APP}`)
}

// Las pantallas de Google cambian según la cuenta (puede aparecer el selector
// de cuentas, una ventana emergente, etc.), así que en vez de un orden fijo se
// revisa cada segundo qué pantalla hay y se hace lo que corresponde. Cada
// acción se hace una sola vez para no reenviar datos en un bucle.
async function completarLogin(context: BrowserContext) {
    const hecho = new Set<string>()
    const una = async (paso: string, accion: () => Promise<unknown>) => {
        if (hecho.has(paso)) return
        hecho.add(paso)
        await accion()
    }
    const limite = Date.now() + 540_000
    // Cada vez que se envía el formulario de Keycloak (la prueba o la persona) es un intento. Se cuenta
    // cuando ya cargó la página de respuesta, para no confundir el error del intento anterior.
    let intentos = 0, fallos = 0
    const escuchadas = new WeakSet<Page>()
    const escuchar = (p: Page) => {
        if (escuchadas.has(p)) return
        escuchadas.add(p)
        let enviado = false
        p.on('request', r => { if (r.method() === 'POST' && r.isNavigationRequest() && /login-actions\/authenticate/.test(r.url())) enviado = true })
        p.on('load', () => { if (enviado) { enviado = false; intentos++ } })
    }

    while (Date.now() < limite) {
        // El login de la app puede abrir una ventana emergente de Google: se revisan todas.
        for (const p of context.pages()) {
            if (p.isClosed()) continue
            if (enLaApp(p)) {
                await p.waitForLoadState('networkidle').catch(() => {})
                console.log(`✅ Gemini Enterprise abierto: ${p.url().split('?')[0]}`)
                return
            }
            const host = new URL(p.url()).hostname

            if (host === 'auth.cloud.google') {
                // «Elegir una cuenta»: Google Cloud recuerda más de una sesión
                // (p. ej. la del piloto antiguo). Se entra con la del piloto de QA
                // si se reconoce; si no, con la primera de la lista.
                const sesiones = p.getByRole('button', { name: /^Acceder a la sesión/ })
                if (await sesiones.first().isVisible().catch(() => false)) {
                    await una(`elegir-${p.url().slice(0, 60)}`, async () => {
                        const deQa = sesiones.filter({ hasText: /qa/i })
                        const elegida = (await deQa.count()) ? deQa.first() : sesiones.first()
                        console.log(`  👤 «Elegir una cuenta»: ${(await elegida.getAttribute('aria-label').catch(() => '')) || 'primera sesión de la lista'}`)
                        await elegida.click()
                    })
                }
            } else if (host === 'accounts.google.com') {
                const correo = p.locator('input[type="email"]:visible')
                const clave = p.locator('input[type="password"]:visible')
                const cuenta = p.getByText(EMAIL, { exact: true }).first()

                if (EMAIL && await correo.isVisible().catch(() => false)) {
                    await una(`correo-${p.url().slice(0, 60)}`, async () => {
                        await correo.fill(EMAIL)
                        await correo.press('Enter')
                        console.log(`  📧 Correo escrito: ${EMAIL}`)
                    })
                } else if (PASSWORD && await clave.isVisible().catch(() => false)) {
                    await una('contraseña', async () => {
                        await clave.fill(PASSWORD)
                        await clave.press('Enter')
                        console.log('  🔑 Contraseña escrita')
                    })
                } else if (EMAIL && await cuenta.isVisible().catch(() => false)) {
                    // Selector de cuentas ("Elige una cuenta"): se pulsa la cuenta de pruebas.
                    await una(`cuenta-${p.url().slice(0, 60)}`, async () => {
                        await cuenta.click()
                        console.log('  👤 Cuenta elegida en el selector de Google')
                    })
                } else {
                    await una('aviso', async () => console.log('  📱 Aprueba el aviso de Google en tu celular...'))
                }
            } else if (host.endsWith('geminisv.com')) {
                // Keycloak (piloto-qa): "Correo institucional" + "Contraseña" + "Iniciar sesión".
                const usuario = p.locator('#kc-form-login #username')
                const clave = p.locator('#kc-form-login #password')
                const errorKc = p.locator(ERROR_KC).filter({ hasText: /\S/ }).first()
                const boton = p.frameLocator('iframe').first().getByRole('button').first()
                escuchar(p)

                if (await usuario.isVisible().catch(() => false)) {
                    // Un error nuevo (de un intento que aún no se contó) = un intento fallido.
                    if (intentos > fallos && await errorKc.isVisible().catch(() => false)) {
                        fallos = intentos
                        const texto = (await errorKc.innerText().catch(() => '')).trim()
                        if (fallos >= INTENTOS_LOGIN) {
                            throw new Error(`❌ El login de QA rechazó los datos ${fallos} veces ("${texto}"). Se detiene la ejecución para no bloquear la cuenta (Keycloak la bloquea 15 min tras 5 fallos seguidos). Revise GOOGLE_EMAIL / GOOGLE_PASSWORD en .env.local y vuelva a ejecutar.`)
                        }
                        console.log(`  ❌ Datos de ingreso incorrectos ("${texto}"), intento ${fallos} de ${INTENTOS_LOGIN}.`)
                        console.log(`  ✍️  Escriba su correo y contraseña en la ventana del navegador y presione «Iniciar sesión» (último intento).`)
                        await avisoEnLaVentana(p, `Datos de ingreso incorrectos (intento ${fallos} de ${INTENTOS_LOGIN}). Escriba su correo y contraseña y presione «Iniciar sesión». Si se equivoca otra vez, la ejecución se detiene.`)
                        await clave.fill('').catch(() => {})
                        await (await usuario.inputValue().catch(() => '') ? clave : usuario).focus().catch(() => {})
                        continue
                    }
                    if (!EMAIL || !PASSWORD) {
                        await una('kc-manual', async () => console.log('  ✍️  Falta GOOGLE_EMAIL o GOOGLE_PASSWORD en .env.local: escribe correo y contraseña en la ventana.'))
                    } else {
                        // Una sola vez: si falla, se muestra el error en vez de reintentar en bucle.
                        await una('kc-login', async () => {
                            await usuario.fill(EMAIL)
                            await clave.fill(PASSWORD)
                            await p.locator('#kc-login').click()
                            console.log(`  🏛️  Correo y contraseña enviados en el login de QA: ${EMAIL}`)
                        })
                    }
                } else if (await boton.isVisible().catch(() => false)) {
                    // Piloto antiguo: el botón "Inicia sesión como ..." vive en un iframe de Google.
                    await una('boton-app', async () => {
                        await boton.click()
                        console.log('  🏛️  Pulsado "Inicia sesión como ..." en Gemini Enterprise')
                    })
                }
            }
        }
        await context.pages()[0].waitForTimeout(1_000)
    }
    throw new Error('❌ No se completó el inicio de sesión en 9 minutos (¿se aprobó el aviso en el celular?)')
}

// Franja roja arriba del formulario de Keycloak para que la persona vea que debe escribir sus datos.
// Al enviar el formulario la página se recarga y la franja desaparece.
async function avisoEnLaVentana(p: Page, texto: string) {
    await p.bringToFront().catch(() => {})
    await p.evaluate((t) => {
        document.getElementById('qa-aviso-login')?.remove()
        const d = document.createElement('div')
        d.id = 'qa-aviso-login'
        d.textContent = t
        d.setAttribute('style', 'position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#c00000;color:#fff;font:600 15px/1.4 Arial,sans-serif;padding:10px 16px;text-align:center')
        document.body.appendChild(d)
    }, texto).catch(() => {})
}
