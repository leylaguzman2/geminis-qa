import { defineConfig } from '@playwright/test'
import dotenv from 'dotenv'
import path from 'path'

// Igual que playwright.config.ts: primero .env.local, para usar los ids de los
// agentes (AGENTE_SAS_ID…) y el portal de QA. Sin esto se usaba el id viejo de
// Cree su SAS, que ya no existe en QA, y el agente no abría.
dotenv.config({ path: path.resolve(__dirname, '../../.env.local'), quiet: true })
// Carpeta de salida por defecto: «Estres» dentro de la carpeta de resultados.
process.env.ESTRES_SALIDA ||= path.join(path.resolve(process.env.RESULTADOS_DIR || 'resultados'), 'Estres')

// Configuración aparte para las pruebas de estrés: sin el reporter de casos
// (no genera Word de casos) y sin el proyecto 'auth' (si la sesión expiró,
// se detiene y avisa en lugar de iniciar sesión).
export default defineConfig({
    testDir: __dirname,
    testMatch: /estres-sas\.spec\.ts/,
    timeout: 30 * 60_000,
    reporter: [['list']],
    outputDir: path.join(__dirname, 'salida-playwright'),
    workers: 1,
    use: {
        channel: 'chrome',
        locale: 'es-SV',
        viewport: { width: 1400, height: 1000 },
        headless: false,
        storageState: path.resolve(__dirname, '../../auth/sesion.json'),
        launchOptions: { ignoreDefaultArgs: ['--enable-automation'] }
    }
})
