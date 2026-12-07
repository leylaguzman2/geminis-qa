import { chromium } from '@playwright/test'
import { marked } from 'marked'
import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'

// Genera el manual en HTML y PDF a partir de docs/manual.md. Se escribe en
// Markdown para que sea fácil agregar cada paso nuevo; el HTML se puede abrir
// en cualquier navegador y el PDF se imprime con el Chrome de la PC (no hay
// Python instalado, y Playwright ya sabe generar PDF).
// La carpeta de salida se configura con MANUAL_DIR en .env.local.
// Correr con: npm run manual
dotenv.config({ path: '.env.local', quiet: true })

const ORIGEN = 'docs/manual.md'
const CARPETA = process.env.MANUAL_DIR || 'docs'
const HTML = path.resolve(CARPETA, 'Manual-Geminys-QA.html')
const PDF = path.resolve(CARPETA, 'Manual-Geminys-QA.pdf')

const fecha = new Date().toLocaleDateString('es-SV', { day: 'numeric', month: 'long', year: 'numeric' })

const estilos = `
    :root { --azul: #0b3d91; --azul-2: #1f4e9e; --texto: #1f2933; --borde: #c8d1dc; --fondo-tabla: #e8eef7; --codigo: #f1f3f5 }
    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 10.5pt; line-height: 1.5; color: var(--texto);
           background: #fff; max-width: 900px; margin: 0 auto; padding: 24px 16px }
    h1 { color: var(--azul); font-size: 22pt; margin-bottom: 4px }
    h2 { color: var(--azul); border-bottom: 2px solid var(--azul); padding-bottom: 3px; margin-top: 22px; break-after: avoid }
    h3 { color: var(--azul-2); margin-top: 16px; break-after: avoid }
    table { border-collapse: collapse; width: 100%; margin: 8px 0; break-inside: avoid }
    th, td { border: 1px solid var(--borde); padding: 5px 8px; text-align: left; vertical-align: top }
    th { background: var(--fondo-tabla) }
    code { background: var(--codigo); padding: 1px 4px; border-radius: 3px; font-family: Consolas, monospace; font-size: 9.5pt; overflow-wrap: anywhere }
    pre { background: var(--codigo); padding: 8px 12px; border-left: 3px solid var(--azul); break-inside: avoid; overflow-x: auto }
    pre code { padding: 0 }
    blockquote { margin: 10px 0; padding: 6px 12px; background: #fff8e1; border-left: 3px solid #f2b705 }
    hr { border: 0; border-top: 1px solid var(--borde); margin: 18px 0 }
    .actualizado { color: #6b7785; font-size: 9pt }
    @media print { body { max-width: none; padding: 0 } .actualizado { display: none } }
`

const contenido = await marked.parse(fs.readFileSync(ORIGEN, 'utf8'))
const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Manual Geminys QA</title>
<style>${estilos}</style>
</head>
<body>
<p class="actualizado">Actualizado el ${fecha}</p>
${contenido}
</body>
</html>
`
fs.mkdirSync(CARPETA, { recursive: true })
fs.writeFileSync(HTML, html)
console.log(`🌐 Manual HTML: ${HTML}`)

const navegador = await chromium.launch({ channel: 'chrome' })
const pagina = await navegador.newPage()
await pagina.goto('file:///' + HTML.replace(/\\/g, '/'))
await pagina.pdf({
    path: PDF,
    format: 'A4',
    printBackground: true,
    margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' },
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: `<div style="font-size:8pt;color:#777;width:100%;padding:0 16mm;display:flex;justify-content:space-between">
        <span>Manual Geminys QA · actualizado el ${fecha}</span>
        <span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`
})
await navegador.close()
console.log(`📄 Manual PDF: ${PDF}`)
