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
// Correr solo el login con: npm run auth
const EMAIL = process.env.GOOGLE_EMAIL || ''
const PASSWORD = process.env.GOOGLE_PASSWORD || ''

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
                const errorKc = p.locator('#input-error-container-username, #input-error-container-password, .pf-v5-c-alert.pf-m-danger, .pf-v5-c-alert.pf-m-warning')
                const boton = p.frameLocator('iframe').first().getByRole('button').first()

                if (await usuario.isVisible().catch(() => false)) {
                    if (await errorKc.filter({ hasText: /\S/ }).first().isVisible().catch(() => false)) {
                        const texto = (await errorKc.filter({ hasText: /\S/ }).first().innerText().catch(() => '')).trim()
                        throw new Error(`❌ El login de QA rechazó los datos: "${texto}". Revisa GOOGLE_EMAIL / GOOGLE_PASSWORD en .env.local`)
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
