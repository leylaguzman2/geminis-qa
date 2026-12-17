import fs from 'fs'
import path from 'path'
import { fichaParaJuez, guardarFichaJuez, textoPdfOrdenado } from './lib/ficha-juez.mts'

// Vuelve a guardar SOLO la ficha que usa el juez (test/Casos de prueba/fuentes/fichas/ficha-<agente>.json),
// sin generar casos, sin Groq ni Claude y sin tocar Jira.
//
//   npm run ficha-juez -- --agente nextgen --documento "C:\...\Ficha del agente _ Next Gen Agent _2_.pdf"
//   npm run ficha-juez -- --agente nextgen --documento "...pdf" --revisar   ← solo muestra los temas, no guarda
//
// Úselo cuando la ficha guardada quedó con los temas corridos (el juez recibía el tema equivocado)
// o cuando cambia la ficha y solo quiere actualizar la fuente del juez.

const argumento = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined }
const salir = (t: string): never => { console.log(`❌ ${t}`); process.exit(1) }

const NOMBRES: Record<string, string> = {
    sas: 'Cree su SAS', finanzas: 'Finanzas personales', nextgen: 'NextGen', dui: 'Trámites con mi DUI',
    consumidor: 'Defensa del consumidor', opiniones: 'Opiniones sobre el portal'
}
try { for (const a of JSON.parse(fs.readFileSync(path.resolve('agentes-extra.json'), 'utf8'))) if (a?.clave && !NOMBRES[a.clave]) NOMBRES[a.clave] = a.nombre } catch { /* sin agentes extra */ }

const clave = (argumento('agente') || '').toLowerCase()
const ruta = (argumento('documento') || '').replace(/^["']|["']$/g, '')
if (!NOMBRES[clave]) salir(`Indique el agente con --agente (${Object.keys(NOMBRES).join(', ')}).`)
if (!ruta || !fs.existsSync(ruta)) salir(`No encuentro el documento: ${ruta || '(falta --documento "ruta del PDF")'}`)
if (!/\.pdf$/i.test(ruta)) salir('Use el PDF de la ficha (el orden de lectura se arma desde el PDF).')

// Igual que «Generar casos»: guiones y espacios raros, y símbolos de «uso privado» de algunas fichas.
const PRIVADOS: Record<string, string> = { '\uE081': '(', '\uE082': ')', '\uE083': '[', '\uE084': ']', '\uE092': ':', '\uE089': '-', '\uE1D7': '→', '\uE088': '-' }
const normalizar = (t: string) => t.replace(/[\uE000-\uF8FF]/g, c => PRIVADOS[c] ?? '')
    .replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u00A0\u2007\u202F\u200B]/g, ' ').replace(/\uFFFD/g, '')

const unpdf: any = await import('unpdf')
const pdf = await unpdf.getDocumentProxy(new Uint8Array(fs.readFileSync(ruta)))
const { text } = await unpdf.extractText(pdf, { mergePages: false })
const texto = normalizar((text as string[]).map((t, i) => `[pág. ${i + 1}]\n${t.replace(/[ \t]+/g, ' ').trim()}`).join('\n\n'))
const textoOrdenado = normalizar(await textoPdfOrdenado(ruta))
const opciones = { clave, agente: NOMBRES[clave], documento: path.basename(ruta), textoOrdenado }

const ficha = fichaParaJuez(texto, opciones)
if (!ficha) salir('El documento no tiene la estructura de una ficha del piloto (reglas comunes y sección E).')
console.log(`\n📗 ${ficha!.version}`)
for (const [t, contenido] of Object.entries(ficha!.temas)) console.log(`   ${contenido.length > 40 ? '✅' : '⚠️ '} ${contenido.slice(0, 110)}${contenido.length > 110 ? '…' : ''}`)
if (process.argv.includes('--revisar')) { console.log('\n(--revisar: no se guardó nada)'); process.exit(0) }
console.log(`\n💾 Fuente del juez de ${NOMBRES[clave]}: ${guardarFichaJuez(texto, opciones)}`)
