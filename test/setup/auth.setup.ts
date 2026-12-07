import { test, Page, BrowserContext } from '@playwright/test'
import fs from 'fs'
import { ARCHIVO_SESION, HOST_APP, URL_AGENTES } from '../utils/sesion'

// Inicio de sesión automático. El sitio tiene DOS inicios de sesión seguidos:
//   1. Google ("Gobierno Digital - Dev"): correo + contraseña + aviso en el celular.
//   2. La app "Gemini Enterprise" ("Iniciar sesión · Gobierno de El Salvador"):
//      botón "Inicia sesión como ..." dentro de un iframe de Google.
// Al terminar, la app abre en vertexaisearch.cloud.google.
//
// Corre antes de las pruebas de los agentes (dependencia en playwright.config.ts):
//   - Si la sesión guardada sigue vigente, entra directo y no pide nada.
//   - Si expiró, escribe correo y contraseña (GOOGLE_EMAIL / GOOGLE_PASSWORD de
//     .env.local) y solo espera a que la persona apruebe el aviso en el celular,
//     que Google no permite automatizar.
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
            console.log('⚠️  Falta GOOGLE_EMAIL o GOOGLE_PASSWORD en .env.local: escribe tus datos a mano en Chrome.')
        }
        // Sin sesión guardada, la página de agentes manda a "Acceder con
        // proveedor" (Google Cloud), que pide un dato que solo tiene el
        // administrador. La entrada correcta es el piloto: ya sabe cuál es el
        // proveedor y lleva al login de Google y luego a "Inicia sesión como ...".
        const ENTRADA = process.env.BASE_URL || 'https://piloto.geminisv.com'
        console.log(`  🚪 Sin sesión guardada: se entra por ${ENTRADA}`)
        await page.goto(ENTRADA)
        await page.waitForLoadState('domcontentloaded')
        await completarLogin(context)
    }

    fs.mkdirSync('auth', { recursive: true })
    await context.storageState({ path: ARCHIVO_SESION })
    console.log(`💾 Sesión guardada en ${ARCHIVO_SESION}`)
})

function enLaApp(page: Page): boolean {
    return new URL(page.url()).hostname === HOST_APP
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

            if (host === 'accounts.google.com') {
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
                // Segundo login: el botón "Inicia sesión como ..." vive en un iframe de Google.
                const boton = p.frameLocator('iframe').first().getByRole('button').first()
                if (await boton.isVisible().catch(() => false)) {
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
