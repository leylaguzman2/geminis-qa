import { spawnSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'

// Prueba la captura de toda la pantalla de Windows que usan las evidencias (scripts/captura-pantalla.ps1),
// de las dos formas que usan las pruebas, y muestra por qué falla si falla.
// Uso: npm run captura:probar  → guarda «prueba-captura-pantalla.jpg» en el Escritorio.
if (process.platform !== 'win32') { console.log('Esta prueba solo funciona en Windows.'); process.exit(1) }
const script = path.resolve('scripts', 'captura-pantalla.ps1')
if (!fs.existsSync(script)) { console.log(`❌ No está ${script}. Ejecute el comando desde la carpeta del proyecto.`); process.exit(1) }
const escritorio = [path.join(os.homedir(), 'Desktop'), path.join(os.homedir(), 'Escritorio'), path.join(os.homedir(), 'OneDrive', 'Desktop'), path.join(os.homedir(), 'OneDrive', 'Escritorio')].find(d => fs.existsSync(d)) ?? process.cwd()
const ps = (args: string[], env: Record<string, string> = {}) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args], { env: { ...process.env, ...env }, encoding: 'utf8', timeout: 30_000 })
const info = ps(['-Command', '$ExecutionContext.SessionState.LanguageMode; (Get-ExecutionPolicy -List | ForEach-Object { "$($_.Scope)=$($_.ExecutionPolicy)" }) -join ", "'])
console.log(`PowerShell: ${(info.stdout || info.stderr || info.error?.message || '').trim().replace(/\s*\n\s*/g, ' · ')}`)
console.log('Capturando la pantalla en 3 segundos…')
await new Promise(r => setTimeout(r, 3000))
const codificado = Buffer.from(fs.readFileSync(script, 'utf8').replace(/^\uFEFF/, ''), 'utf16le').toString('base64')
let alguna = false
for (const [nombre, args] of [['codificada', ['-EncodedCommand', codificado]], ['archivo', ['-File', script]]] as [string, string[]][]) {
    const ruta = path.join(escritorio, `prueba-captura-pantalla-${nombre}.jpg`)
    fs.rmSync(ruta, { force: true })
    const r = ps(args, { CAPTURA_RUTA: ruta, CAPTURA_X: '100', CAPTURA_Y: '100', CAPTURA_TITULO: '' })
    if (fs.existsSync(ruta) && fs.statSync(ruta).size > 0) { alguna = true; console.log(`✅ Forma ${nombre}: ${ruta} (${(r.stdout || '').trim()})`) }
    else console.log(`❌ Forma ${nombre}: no se pudo.\n${(r.stderr || r.error?.message || r.stdout || 'sin detalle').trim()}\n`)
}
console.log(alguna ? '\nAbra la imagen y revise que se vea toda la pantalla, con la barra de tareas y la hora.' : '\nEnvíe este mensaje completo para revisarlo.')
