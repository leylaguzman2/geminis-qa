import { test, expect } from '@playwright/test'
import fs from 'fs'
import { HOST_APP, URL_AGENTES } from '../utils/sesion'

// Prueba de exploración (Paso 3 del README): no valida nada todavía, solo
// abre la página "Agentes" de Gemini Enterprise con la sesión guardada y deja
// evidencia de lo que hay en la pantalla (captura + árbol de accesibilidad)
// para saber cómo se llaman los agentes y sus botones/campos antes de
// escribir las pruebas reales.
// Correr con: npm run explorar
test.describe('Geminys - Exploración del sitio @explorar', () => {

    test('Abrir la página de agentes con la sesión guardada y capturar la estructura', async ({ page }) => {
        await page.goto(URL_AGENTES)
        await page.waitForLoadState('networkidle').catch(() => {})

        // Si termina en Google o en una pantalla "Iniciar sesión", la sesión
        // expiró o quedó a medias: hay que repetir `npm run auth`.
        expect(new URL(page.url()).hostname, 'La sesión expiró — corre de nuevo: npm run auth').toBe(HOST_APP)

        fs.mkdirSync('evidencias/exploracion', { recursive: true })
        await page.screenshot({ path: 'evidencias/exploracion/agentes.png', fullPage: true })
        const arbol = await page.locator('body').ariaSnapshot()
        fs.writeFileSync('evidencias/exploracion/agentes-aria.yml', arbol)

        console.log(`  🌐 URL: ${page.url()}`)
        console.log(`  📄 Título: ${await page.title()}`)
        console.log('  📸 Evidencia en evidencias/exploracion/ (agentes.png y agentes-aria.yml)')

        // La galería solo muestra 4 agentes por sección: el filtro "De tu
        // organización" muestra todos los del Gobierno (ahí deben estar los nuestros).
        await page.getByRole('button', { name: /De tu organización|From your organization/ }).click()
        await page.waitForLoadState('networkidle').catch(() => {})
        await page.screenshot({ path: 'evidencias/exploracion/agentes-organizacion.png', fullPage: true })
        fs.writeFileSync('evidencias/exploracion/agentes-organizacion-aria.yml', await page.locator('body').ariaSnapshot())

        // Cada tarjeta de agente tiene su nombre como encabezado de nivel 3.
        // innerText y no textContent: algunos encabezados traen el nombre de un
        // ícono ("agent") y saltos de línea que ensucian la lista.
        const nombres = (await page.getByRole('heading', { level: 3 }).allInnerTexts())
            .map(n => n.replace(/\s+/g, ' ').trim())
        console.log(`  🤖 Encabezados de la galería (${nombres.length}):`)
        nombres.forEach(n => console.log(`     - ${n}`))
        for (const agente of ['Cree su SAS', 'Finanzas personales']) {
            const esta = nombres.some(n => n.trim().toLowerCase() === agente.toLowerCase())
            console.log(`  ${esta ? '✅' : '❔'} "${agente}" ${esta ? 'aparece' : 'no aparece'}`)
        }
    })
})
