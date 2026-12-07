import { chromium } from '@playwright/test'
import { spawn } from 'child_process'
import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'
import readline from 'readline/promises'

// Guardar la sesión iniciando sesión A MANO en un Chrome normal (npm run sesion).
//
// Por qué existe: Google suele bloquear el inicio de sesión en ventanas que
// controla Playwright (la de "npm run auth"), sobre todo en cuentas
// institucionales. Aquí Chrome se abre como un Chrome cualquiera (sin la marca
// de navegador automatizado), la persona inicia sesión como siempre y, al
// final, el script solo se conecta para COPIAR las cookies a auth/sesion.json.
// Después, "npm run caso" y "npm test" usan esa sesión sin pedir nada.
//
// Usa un perfil de Chrome aparte (auth/perfil-chrome) para no tocar el Chrome
// de todos los días. Ese perfil y auth/sesion.json están en .gitignore: nunca
// se comparten (tienen las cookies de la cuenta).

dotenv.config({ path: path.resolve('.env.local'), quiet: true })

const ARCHIVO_SESION = 'auth/sesion.json'
const ARCHIVO_INFO_SESION = 'auth/sesion-info.json'
const PUERTO = 9222
const ENTRADA = (process.env.BASE_URL || 'https://piloto-qa.geminisv.com').replace(/\/+$/, '')
const HOST_APP = 'vertexaisearch.cloud.google'
// Instancia de Gemini Enterprise de ese portal (mismo valor que test/utils/sesion.ts).
const CID_APP = process.env.CID_APP || 'afc0f7ef-89b5-416d-9a13-24078d5dc155'
// Un perfil de Chrome por portal: el perfil del piloto antiguo guardaba su
// login y hacía que se volviera a guardar la sesión vieja.
const PERFIL = path.resolve(`auth/perfil-chrome-${new URL(ENTRADA).hostname}`)

// Dónde suele estar Chrome en Windows (y en Mac/Linux, por si acaso).
function buscarChrome(): string | null {
    const candidatos = [
        process.env.CHROME_PATH,
        path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
        path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
        path.join(process.env['LOCALAPPDATA'] || '', 'Google\\Chrome\\Application\\chrome.exe'),
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/usr/bin/google-chrome'
    ]
    return candidatos.find(c => c && fs.existsSync(c)) ?? null
}

const chrome = buscarChrome()
if (!chrome) {
    console.log('❌ No se encontró Chrome. Indique la ruta en .env.local, por ejemplo:')
    console.log('   CHROME_PATH=C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
    process.exit(1)
}

fs.mkdirSync(PERFIL, { recursive: true })
console.log('\n🌐 Abriendo Chrome (perfil de pruebas aparte, no es su Chrome de siempre)...')
// Se lanza Chrome directamente (no con Playwright): así Google lo ve como un
// navegador normal. El puerto de depuración solo sirve para copiar la sesión al final.
spawn(chrome, [
    `--remote-debugging-port=${PUERTO}`,
    `--user-data-dir=${PERFIL}`,
    '--no-first-run',
    '--no-default-browser-check',
    ENTRADA
], { detached: true, stdio: 'ignore' }).unref()

console.log(`\n👉 En esa ventana de Chrome (${ENTRADA}):`)
console.log(`   1. Inicie sesión con su correo institucional y la contraseña nueva.`)
console.log(`   2. Si aparece «Elegir una cuenta», elija la sesión de QA.`)
console.log(`   3. Espere a ver la página de Gemini Enterprise con los agentes.`)
const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
await rl.question('\n✅ Cuando ya vea los agentes, vuelva aquí y presione Enter... ')
rl.close()

try {
    const navegador = await chromium.connectOverCDP(`http://127.0.0.1:${PUERTO}`)
    const contexto = navegador.contexts()[0]
    // Solo se guarda si hay una pestaña en la instancia de ESTE portal: así no
    // se vuelve a guardar por error la sesión del piloto antiguo.
    const enLaApp = contexto.pages().some(p => {
        try { const u = new URL(p.url()); return u.hostname === HOST_APP && u.pathname.includes(`/cid/${CID_APP}`) } catch { return false }
    })
    if (!enLaApp) {
        console.log(`❌ No veo ninguna pestaña de Gemini Enterprise del portal ${ENTRADA} (instancia ${CID_APP}).`)
        console.log('   No se guardó nada (la sesión anterior queda igual). Espere a ver los agentes')
        console.log('   y vuelva a ejecutar: npm run sesion')
        process.exit(1)
    }
    await contexto.storageState({ path: ARCHIVO_SESION })
    fs.writeFileSync(ARCHIVO_INFO_SESION, JSON.stringify({ entrada: ENTRADA, cid: CID_APP, guardada: new Date().toISOString() }, null, 2))
    console.log(`💾 Sesión de ${ENTRADA} guardada en ${ARCHIVO_SESION}. Ya puede cerrar esa ventana de Chrome.`)
    console.log('▶️  Siguiente paso: npm run caso FIN-RAZ-04')
    process.exit(0)
} catch (e) {
    console.log(`❌ No se pudo leer la sesión de Chrome: ${(e instanceof Error ? e.message : String(e)).split('\n')[0]}`)
    console.log('   ¿Se cerró la ventana de Chrome antes de presionar Enter? Vuelva a ejecutar: npm run sesion')
    process.exit(1)
}
