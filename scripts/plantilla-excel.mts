import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'
import { crearLibro, nombreArchivo, prefijoDe } from './lib/excel-casos.mts'

// Crea el Excel de casos de un agente con la plantilla (npm run plantilla).
//
//   npm run plantilla -- --agente dui
//   npm run plantilla -- --agente dui --carpeta "C:\Users\...\Agentes Geminy\Insumos para pruebas"
//   npm run plantilla -- --agente dui --vacia        ← sin los casos que ya tiene
//
// Incluye los casos que el agente ya tiene en test/Casos de prueba/casos-jira (salvo --vacia).
// Si el archivo ya existe no lo reemplaza: así no se pierde lo que se escribió en él.
// Después ponga su ruta en .env.local (EXCEL_CASOS_<AGENTE>) para que «Actualizar Excel» lo use.

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

const argumento = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined }
const clave = (argumento('agente') || '').toLowerCase()
const config = fs.existsSync('agents.config.ts') ? fs.readFileSync('agents.config.ts', 'utf8') : ''
const agentes = new Map([...config.matchAll(/^\s{4}(\w+):\s*\{\s*\n\s*nombre:\s*'([^']+)'/gm)].map(m => [m[1], m[2]]))
try { for (const a of JSON.parse(fs.readFileSync('agentes-extra.json', 'utf8'))) if (a?.clave) agentes.set(a.clave, a.nombre) } catch { /* sin agentes extra */ }
if (!agentes.has(clave)) { console.log(`❌ Indique el agente con --agente (${[...agentes.keys()].join(', ')}).`); process.exit(1) }

const nombre = agentes.get(clave)!
const te = process.env[`TE_${clave.toUpperCase()}`]?.trim() || (() => { try { return JSON.parse(fs.readFileSync('agentes-te.json', 'utf8'))[clave]?.te ?? '' } catch { return '' } })()
const casos = process.argv.includes('--vacia') ? [] : (() => {
    try { return JSON.parse(fs.readFileSync(path.join('test', 'Casos de prueba', 'casos-jira', `casos-jira-${clave}.json`), 'utf8')).casos ?? [] } catch { return [] }
})()
const filas = casos.map((c: any) => ({
    jira: c.jira || '', codigo: c.codigoExcel || '', grupo: c.grupo || 'Típico', mensaje: c.mensaje || '',
    esperado: /^Sin resultado esperado/.test(c.esperado || '') ? '' : c.esperado || '', criterios: c.criterios ?? [],
    precondicion: c.precondicion || '', fuente: c.fuente || '', critico: c.severidad === 'Alta'
}))
const carpeta = path.resolve((argumento('carpeta') || '.').replace(/^["']|["']$/g, ''))
const destino = path.join(carpeta, nombreArchivo(nombre))
if (fs.existsSync(destino)) { console.log(`❌ Ya existe ${destino}: no se reemplaza. Bórrelo o use otra --carpeta.`); process.exit(1) }
fs.mkdirSync(carpeta, { recursive: true })
fs.writeFileSync(destino, await crearLibro({ clave, nombre, prefijo: prefijoDe(clave), te }, filas))
console.log(`💾 ${destino} (${filas.length} caso/s)`)
console.log(`   En .env.local:  EXCEL_CASOS_${clave.toUpperCase()}=${destino}`)
