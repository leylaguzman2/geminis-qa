import { defineConfig } from '@playwright/test'
import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'
dotenv.config({ path: path.resolve(__dirname, '.env.local'), quiet: true })
// sesion.ts lee BASE_URL y CID_APP: se importa DESPUÉS de cargar .env.local.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ARCHIVO_SESION, sesionEsDeEstePortal } = require('./test/utils/sesion') as typeof import('./test/utils/sesion')
// La sesión guardada solo se reutiliza si es del portal e instancia actuales:
// si se cambió BASE_URL (p. ej. al piloto de QA), npm run auth empieza limpio.
const sesionVigente = fs.existsSync(ARCHIVO_SESION) &&
    sesionEsDeEstePortal(r => fs.existsSync(r) ? fs.readFileSync(r, 'utf8') : null)

export default defineConfig({
    testDir: './test',
    timeout: 180_000,
    // Antes de ejecutar: páginas oficiales del juez al día (npm run fuentes; ver fuentes-web.global.ts).
    globalSetup: require.resolve('./test/setup/fuentes-web.global.ts'),
    // list: avance en consola. html: reporte técnico (sin abrirse solo, porque
    // al abrirse deja la consola esperando y bloquearía el menú de casos).
    // reporte-word-qa: un Word por ejecución con resumen, análisis y capturas.
    reporter: [
        ['list'],
        ['html', { open: 'never' }],
        // Smoke (SMOKE=1, npm run test:smoke): reporte propio, sin historial ni Excel.
        // Regresión: evidencia por caso con la plantilla institucional.
        process.env.SMOKE === '1' ? ['./test/utils/reporte-smoke.ts'] : ['./test/utils/reporte-word-qa.ts'],
        // Formato anterior (un Word + PDF por caso): solo si REPORTE_ANTERIOR=1.
        ...(process.env.REPORTE_ANTERIOR === '1' ? [['./test/utils/reporte-casos.ts'] as [string]] : [])
    ],
    outputDir: './evidencias/ultima-corrida',
    // En serie: todas las pruebas usan la misma cuenta y los agentes pueden
    // mezclar conversaciones si se abren varias sesiones a la vez.
    workers: 1,
    fullyParallel: false,
    use: {
        baseURL: process.env.BASE_URL || 'https://piloto-qa.geminisv.com',
        // Chrome instalado en la PC (no el Chromium de Playwright): Google
        // suele bloquear el inicio de sesión en navegadores automatizados.
        channel: 'chrome',
        // Gemini Enterprise traduce su interfaz según el idioma del navegador:
        // sin esto sale en inglés ("Agents", "Show more") y los selectores
        // no coincidirían con lo que ve un ciudadano.
        locale: 'es-SV',
        viewport: null,
        launchOptions: {
            args: ['--start-maximized'],
            ignoreDefaultArgs: ['--enable-automation']
        },
        headless: !!process.env.CI,
        // La evidencia oficial de los casos es el Word/PDF (reporte-casos.ts).
        // Video y trace pesan ~12 MB por fallo: solo se graban al depurar
        // (en PowerShell: $env:DEPURAR=1; npm run casos).
        screenshot: 'only-on-failure',
        video: process.env.DEPURAR ? 'retain-on-failure' : 'off',
        trace: process.env.DEPURAR ? 'retain-on-failure' : 'off'
    },
    projects: [
        {
            // Inicio de sesión automático (solo se detiene para el aviso del
            // celular). Si la sesión guardada sigue vigente, termina en segundos.
            name: 'auth',
            testMatch: /auth\.setup\.ts/,
            timeout: 600_000,
            // Sin video ni trace: así no queda grabado el inicio de sesión.
            // Se parte de la sesión guardada solo si es de este portal (ver arriba).
            use: {
                headless: false, video: 'off', trace: 'off', screenshot: 'off',
                storageState: sesionVigente ? ARCHIVO_SESION : undefined
            }
        },
        {
            // Pruebas de los agentes: antes corre 'auth' para asegurar una
            // sesión vigente, y luego reutilizan la sesión guardada.
            name: 'agentes',
            testMatch: /\.spec\.ts/,
            dependencies: ['auth'],
            use: { storageState: ARCHIVO_SESION }
        }
    ]
})
