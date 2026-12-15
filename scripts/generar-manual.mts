import { chromium } from '@playwright/test'
import { marked } from 'marked'
import dotenv from 'dotenv'
import JSZip from 'jszip'
import fs from 'fs'
import path from 'path'

// Genera el manual en HTML y PDF a partir de docs/manual.md. Se escribe en
// Markdown para que sea fácil agregar cada paso nuevo; el HTML se puede abrir
// en cualquier navegador y el PDF se imprime con el Chrome de la PC (no hay
// Python instalado, y Playwright ya sabe generar PDF).
// La carpeta de salida se configura con MANUAL_DIR en .env.local.
// Lleva la portada institucional de los reportes (escudo de la plantilla
// plantillas/Plantilla_Reporte_GOES.docx, mismos colores y campos).
//
// Correr con: npm run manual
// Otro documento con la misma portada (ej. solo las novedades):
//   npm run manual -- --origen docs/novedades.md --archivo Manual-Geminis-QA-novedades --subtitulo "MANUAL GEMINIS QA · NOVEDADES"
dotenv.config({ path: '.env.local', quiet: true })

const argumento = (nombre: string) => { const i = process.argv.indexOf(`--${nombre}`); return i > 0 ? process.argv[i + 1] : undefined }
const ORIGEN = argumento('origen') || 'docs/manual.md'
const ARCHIVO = argumento('archivo') || 'Manual-Geminis-QA'
const SUBTITULO = argumento('subtitulo') || 'MANUAL GEMINIS QA'
const PROYECTO = argumento('proyecto') || 'GEMINIS QA · AGENTES DEL PILOTO MINEC'
const PLANTILLA = 'plantillas/Plantilla_Reporte_GOES.docx'
const CARPETA = process.env.MANUAL_DIR || 'docs'
const HTML = path.resolve(CARPETA, `${ARCHIVO}.html`)
const PDF = path.resolve(CARPETA, `${ARCHIVO}.pdf`)

const hoy = new Date()
const fecha = hoy.toLocaleDateString('es-SV', { day: 'numeric', month: 'long', year: 'numeric' })
const fechaCorta = `${String(hoy.getDate()).padStart(2, '0')}/${String(hoy.getMonth() + 1).padStart(2, '0')}/${hoy.getFullYear()}`
const elaboradoPor = process.env.QA_NOMBRE || 'Leyla Guzmán'
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Escudo de la portada: la imagen de la plantilla institucional (la misma de los reportes).
async function escudo(): Promise<string> {
    try {
        const zip = await JSZip.loadAsync(fs.readFileSync(PLANTILLA))
        const imagen = Object.keys(zip.files).filter(n => /^word\/media\/.+\.(png|jpe?g)$/i.test(n)).sort()[0]
        if (!imagen) return ''
        const tipo = /\.png$/i.test(imagen) ? 'image/png' : 'image/jpeg'
        return `data:${tipo};base64,${(await zip.file(imagen)!.async('nodebuffer')).toString('base64')}`
    } catch {
        console.log(`⚠️  No se pudo leer el escudo de ${PLANTILLA}: la portada sale sin escudo.`)
        return ''
    }
}

const estilos = `
    :root { --azul: #0b3d91; --azul-2: #1f4e9e; --texto: #1f2933; --borde: #c8d1dc; --fondo-tabla: #e8eef7; --codigo: #f1f3f5;
            --goes-azul: #1B365D; --goes-oro: #B8913A; --goes-gris: #7F7F7F; --goes-texto: #404040; --goes-linea: #D0D7E2 }
    /* Pie de página con CSS (márgenes de @page): así la portada (primera página) va sin pie. */
    @page { size: A4; margin: 18mm 16mm;
        @bottom-left { content: "Manual Geminis QA · actualizado el ${fecha}"; font: 8pt Arial, sans-serif; color: #777 }
        @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 8pt Arial, sans-serif; color: #777 } }
    @page :first { margin: 0; @bottom-left { content: none } @bottom-right { content: none } }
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
    img { max-width: 100%; border: 1px solid var(--borde); border-radius: 6px; margin: 6px 0 10px; break-inside: avoid }
    .actualizado { color: #6b7785; font-size: 9pt }

    /* Portada institucional (igual que la de los reportes de QA) */
    .portada { font-family: Arial, sans-serif; color: var(--goes-texto); text-align: center; padding: 40px 0 60px;
               border-bottom: 1px solid var(--borde); margin-bottom: 24px }
    .portada .escudo { width: 52mm; height: auto; border: 0; border-radius: 0; margin: 0 auto 6mm; display: block }
    .portada .unidad { color: var(--goes-gris); font-style: italic; font-size: 12pt; letter-spacing: .5px; margin: 0 0 14mm }
    .portada .titulos { border-top: 1.5pt solid var(--goes-oro); border-bottom: 1.5pt solid var(--goes-oro);
                        padding: 6mm 0; margin: 0 6mm 18mm }
    .portada .titulo { color: var(--goes-azul); font-weight: bold; font-size: 20pt; margin: 0 0 2mm; letter-spacing: .3px }
    .portada .subtitulo { color: var(--goes-texto); font-size: 14pt; margin: 0 }
    .portada table.datos { width: auto; min-width: 70%; margin: 0 auto; border: 0; text-align: left; break-inside: avoid }
    .portada table.datos td { border: 0; border-bottom: 0.5pt solid var(--goes-linea); padding: 5px 10px 5px 4px; font-size: 10pt }
    .portada table.datos td:first-child { color: var(--goes-azul); font-weight: bold; width: 42mm }

    @media print {
        body { max-width: none; padding: 0 }
        .actualizado { display: none }
        .portada { height: 297mm; box-sizing: border-box; padding: 38mm 22mm 0; border: 0; margin: 0; break-after: page }
    }
`

// Las imágenes (docs/img/…) se incrustan en el HTML: así se ven aunque el manual se guarde en
// otra carpeta (MANUAL_DIR) y el PDF las lleva adentro.
const TIPOS: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml' }
const contenido = (await marked.parse(fs.readFileSync(ORIGEN, 'utf8'))).replace(/<img src="([^"]+)"/g, (todo: string, src: string) => {
    if (/^(https?:|data:)/i.test(src)) return todo
    const archivo = path.resolve(path.dirname(ORIGEN), decodeURI(src))
    if (!fs.existsSync(archivo)) { console.log(`⚠️  No se encontró la imagen ${src}`); return todo }
    const tipo = TIPOS[path.extname(archivo).toLowerCase()] ?? 'application/octet-stream'
    return `<img src="data:${tipo};base64,${fs.readFileSync(archivo).toString('base64')}"`
})

const logo = await escudo()
const portada = `<section class="portada">
${logo ? `<img class="escudo" src="${logo}" alt="Gobierno de El Salvador">` : ''}
<p class="unidad">TRÁMITES INTERNOS - QA</p>
<div class="titulos"><p class="titulo">AGENTE GEMINI ENTERPRISE</p><p class="subtitulo">${esc(SUBTITULO)}</p></div>
<table class="datos">
<tr><td>Proyecto</td><td>${esc(PROYECTO)}</td></tr>
<tr><td>Fecha</td><td>${fechaCorta}</td></tr>
<tr><td>Elaborado por</td><td>${esc(elaboradoPor)}</td></tr>
</table>
</section>`

const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(SUBTITULO)}</title>
<style>${estilos}</style>
</head>
<body>
${portada}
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
// Márgenes y pie de página van en el CSS (@page): así la portada queda sin márgenes ni pie.
await pagina.pdf({ path: PDF, format: 'A4', printBackground: true, preferCSSPageSize: true })
await navegador.close()
console.log(`📄 Manual PDF: ${PDF}`)
