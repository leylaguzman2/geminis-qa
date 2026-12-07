import { test, expect, Page } from '@playwright/test'
import fs from 'fs'
import { AGENTES, urlConversacionNueva } from '../utils/agentes'
import { HOST_APP } from '../utils/sesion'

// Prueba de exploración del chat de cada agente (Paso 4 del README): todavía
// no valida respuestas, solo abre una conversación nueva, envía un saludo y
// deja evidencia (capturas + árbol de accesibilidad + texto) ANTES y DESPUÉS
// de la respuesta. Comparando ambos árboles se ven los selectores reales del
// campo de texto, el botón de enviar y los mensajes del agente, para escribir
// los page objects sin inventarlos.
// Correr con: npm run explorar
const MENSAJE = 'Hola, ¿en qué me puede ayudar?'
const CARPETA = 'evidencias/exploracion'

// Espera a que el agente termine de responder. Mientras genera ("Estamos
// trabajando en ello...") aparece el botón "Detener" junto al campo; cuando
// desaparece, la respuesta está completa. (No sirve comparar innerText: no
// lee el shadow DOM donde Gemini Enterprise dibuja los mensajes.)
async function esperarRespuesta(page: Page): Promise<number> {
    const inicio = Date.now()
    const detener = page.getByRole('button', { name: 'Detener' })
    await detener.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {})
    await detener.waitFor({ state: 'hidden', timeout: 150_000 })
    return Math.round((Date.now() - inicio) / 1000)
}

async function guardarEvidencia(page: Page, nombre: string) {
    await page.screenshot({ path: `${CARPETA}/${nombre}.png`, fullPage: true })
    fs.writeFileSync(`${CARPETA}/${nombre}-aria.yml`, await page.locator('body').ariaSnapshot())
}

test.describe('Geminys - Exploración del chat de los agentes @explorar', () => {

    for (const [clave, agente] of Object.entries(AGENTES)) {
        test(`Abrir "${agente.nombre}", enviar un saludo y capturar el chat`, async ({ page }) => {
            fs.mkdirSync(CARPETA, { recursive: true })

            console.log(`\n🤖 ${agente.nombre}`)
            await page.goto(urlConversacionNueva(agente))
            await page.waitForLoadState('networkidle').catch(() => {})
            expect(new URL(page.url()).hostname, 'La sesión expiró — corre de nuevo: npm run auth').toBe(HOST_APP)

            await guardarEvidencia(page, `chat-${clave}-1-antes`)
            console.log(`  📸 Chat abierto: ${CARPETA}/chat-${clave}-1-antes.png`)

            // El campo "Preguntar a <agente>" NO es un textbox para accesibilidad:
            // es un editor ProseMirror (div contenteditable) dentro del shadow DOM
            // de <ucs-search-bar>. Los selectores CSS de Playwright atraviesan
            // el shadow DOM, por eso se ubica por su clase.
            const campo = page.locator('ucs-search-bar div.ProseMirror')
            await expect(campo, 'No se encontró el campo para escribir').toBeVisible({ timeout: 30_000 })
            console.log('  ✏️  Campo encontrado: ucs-search-bar div.ProseMirror')

            await campo.fill(MENSAJE)
            await campo.press('Enter')
            console.log(`  💬 Enviado: "${MENSAJE}"`)

            const segundos = await esperarRespuesta(page)
            console.log(`  ⏱️  El agente respondió en ${segundos} s`)

            await guardarEvidencia(page, `chat-${clave}-2-respuesta`)
            // ariaSnapshot sí atraviesa el shadow DOM: es la forma de leer la conversación.
            fs.writeFileSync(`${CARPETA}/chat-${clave}-texto.yml`, await page.getByRole('main').ariaSnapshot())
            console.log(`  📸 Respuesta: ${CARPETA}/chat-${clave}-2-respuesta.png (+ -aria.yml y -texto.yml)`)
        })
    }
})
