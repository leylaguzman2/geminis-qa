import { defineConfig } from '@playwright/test'
import path from 'path'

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
