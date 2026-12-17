import ExcelJS from 'exceljs'
import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'

// Escribe en el Excel de avance el resultado de la última ejecución de cada
// caso (npm run excel), como lo hicimos a mano el 23 y 24 nov 2026:
//
//   npm run excel -- --excel "C:\...\Casos_Prueba_CreaTuSAS_Jira_Ejecucion.xlsx"
//
// Lee historial.json de RESULTADOS_DIR (lo escribe el reporte al terminar cada
// corrida) y, por cada fila del Excel cuya columna A sea una clave de Jira,
// busca la ejecución más reciente de ese Sub Test (refSuite "Jira GOOG-204 …")
// y llena:
//   C · Estado              Pasa / Falla / Revisar / No ejecutado
//   D · Observación         resumen del juez y errores
//   E · Fecha de ejecución  AAAA-MM-DD
// Las filas sin clave de Jira (casos cargados desde la plantilla que aún no están en
// Jira) se buscan por su código (columna B) si se indica --prefijo (lo pasa el panel):
//   npm run excel -- --excel "C:\...\Casos_Prueba_TramitesConMiDui_Jira_Ejecucion.xlsx" --prefijo DUI
// Las demás celdas y hojas no se tocan. Antes de escribir guarda una copia
// "<nombre>.respaldo.xlsx" por si hay que volver atrás.
// El Excel debe estar CERRADO (Excel bloquea el archivo mientras está abierto).
// No toca Jira.

dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), quiet: true })

function argumento(nombre: string): string | undefined {
    const i = process.argv.indexOf(`--${nombre}`)
    return i > 0 ? process.argv[i + 1] : undefined
}

// Acepta la ruta del archivo o la de su carpeta: si es una carpeta y tiene un
// solo Excel de casos, usa ese; si tiene varios, los lista para elegir.
function resolverExcel(ruta: string | undefined): string {
    const limpia = (ruta ?? '').trim().replace(/^["']|["']$/g, '')
    if (!limpia || !fs.existsSync(limpia)) {
        console.log(`❌ No encuentro el Excel: ${limpia || '(no indicado)'}`)
        console.log('   Usa --excel "ruta del archivo .xlsx" o define EXCEL_CASOS_SAS en .env.local (sin comillas)')
        process.exit(1)
    }
    if (fs.statSync(limpia).isFile()) return limpia
    const excels = fs.readdirSync(limpia).filter(f => /\.xlsx$/i.test(f) && !f.startsWith('~$') && !/respaldo/i.test(f))
    if (excels.length === 1) {
        console.log(`📄 Se usa el único Excel de la carpeta: ${excels[0]}`)
        return path.join(limpia, excels[0])
    }
    console.log(`❌ ${limpia} es una CARPETA, no un archivo. Pon la ruta completa del Excel, incluido el nombre .xlsx.`)
    if (excels.length) {
        console.log('   Excel que hay en esa carpeta:')
        excels.forEach(f => console.log(`   - ${path.join(limpia, f)}`))
    }
    process.exit(1)
}

const rutaExcel = resolverExcel(argumento('excel') || process.env.EXCEL_CASOS_SAS)
const hoja = argumento('hoja') || process.env.EXCEL_HOJA || 'Casos de prueba'
// Solo ejecuciones desde esta fecha (AAAA-MM-DD); por defecto, todas.
const desde = argumento('desde')
const historialRuta = path.join(path.resolve(process.env.RESULTADOS_DIR || 'resultados'), 'historial.json')

if (!fs.existsSync(historialRuta)) {
    console.log(`❌ No hay ejecuciones todavía (${historialRuta}). Corre primero los casos.`)
    process.exit(1)
}

// Los estados del proyecto, en el idioma del Excel de avance.
const ESTADO_EXCEL: Record<string, string> = {
    'PASADO': 'Pasa', 'CON ERROR': 'Falla', 'NO EVALUADO': 'Revisar', 'NO REPRODUCIDO': 'No ejecutado'
}
const COLOR: Record<string, string> = { 'Pasa': 'FFC6EFCE', 'Falla': 'FFFFC7CE', 'Revisar': 'FFFFEB9C', 'No ejecutado': 'FFD9D9D9' }

interface Entrada { fecha: string, id: string, refSuite?: string, estado: string, errores: string[], nota?: number, juez?: string, repeticiones?: string, revisionQA?: { estadoJuez: string, resultado: string, causa?: string, causaTexto?: string, motivo: string, por: string } }
const historial: Entrada[] = JSON.parse(fs.readFileSync(historialRuta, 'utf8'))

// La ejecución más reciente de cada clave de Jira.
const ultima = new Map<string, Entrada>()
const ultimaPorId = new Map<string, Entrada>()
const prefijo = (argumento('prefijo') || '').toUpperCase().replace(/[^A-Z]/g, '')
for (const e of historial) {
    if (!desde || e.fecha.slice(0, 10) >= desde) {
        const previaId = ultimaPorId.get(e.id)
        if (!previaId || e.fecha > previaId.fecha) ultimaPorId.set(e.id, e)
    }
    const clave = e.refSuite?.match(/Jira ([A-Z]+-\d+)/)?.[1]
    if (!clave || (desde && e.fecha.slice(0, 10) < desde)) continue
    const previa = ultima.get(clave)
    if (!previa || e.fecha > previa.fecha) ultima.set(clave, e)
}

function observacion(e: Entrada): string {
    const partes: string[] = []
    // Resultado corregido por QA (panel › Resultados › «Corregir resultado»): va primero.
    if (e.revisionQA) partes.push(`Corregido por QA (${e.revisionQA.por}): el juez dio ${ESTADO_EXCEL[e.revisionQA.estadoJuez] ?? e.revisionQA.estadoJuez}. Motivo: ${[e.revisionQA.causaTexto, e.revisionQA.motivo].filter(Boolean).join('. ')}`)
    if (e.nota) partes.push(`Juez ${e.nota}/5${e.juez ? `: ${e.juez}` : ''}`)
    else if (e.juez) partes.push(e.juez)
    // Los errores ya traen el detalle de reglas y juez; se evita repetir el resumen.
    const errores = e.errores.filter(x => !(e.juez && x.includes(e.juez)))
    if (errores.length) partes.push(errores.join(' | '))
    if (e.repeticiones) partes.push(e.repeticiones)
    partes.push(`Caso ${e.id} (automatizado)`)
    return partes.join(' · ').slice(0, 1500)
}

// C-01 → DUI-C-01 (igual que al cargar los casos).
function idDelCaso(pref: string, codigo: string): string {
    const numero = codigo.match(/(\d+)$/)![1].padStart(2, '0')
    const tipo = codigo.startsWith('QA-') ? 'QA' : codigo.split('-')[0]
    return `${pref}-${tipo}-${numero}`
}

const fechaLocal = (iso: string) => {
    const f = new Date(iso)
    return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
}

const libro = new ExcelJS.Workbook()
await libro.xlsx.readFile(rutaExcel)
const pestaña = libro.getWorksheet(hoja)
if (!pestaña) {
    console.log(`❌ El Excel no tiene la hoja "${hoja}"`)
    process.exit(1)
}

let actualizadas = 0
pestaña.eachRow((fila, n) => {
    if (n === 1) return
    const clave = String(fila.getCell(1).text || '').trim()
    // Código de la columna B: «C-01» (plantilla) o «C-01 | mensaje (grupo)» (Excel anterior).
    const codigo = String(fila.getCell(2).text || '').trim().toUpperCase().match(/^([A-Z]+(?:-[A-Z]+)?-\d+)/)?.[1]
    const e = ultima.get(clave) ?? (!clave && prefijo && codigo ? ultimaPorId.get(idDelCaso(prefijo, codigo)) : undefined)
    if (!e) return
    const estado = ESTADO_EXCEL[e.estado] ?? e.estado
    const celdaEstado = fila.getCell(3)
    celdaEstado.value = estado
    celdaEstado.font = { name: 'Arial', size: 10, bold: true }
    if (COLOR[estado]) celdaEstado.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR[estado] } }
    const celdaObs = fila.getCell(4)
    celdaObs.value = observacion(e)
    celdaObs.alignment = { wrapText: true, vertical: 'top' }
    fila.getCell(5).value = fechaLocal(e.fecha)
    actualizadas++
    console.log(`  ${estado === 'Pasa' ? '✅' : estado === 'Falla' ? '❌' : '🔍'} ${clave || codigo} (${e.id}) → ${estado}`)
})

const respaldo = rutaExcel.replace(/\.xlsx$/i, '.respaldo.xlsx')
fs.copyFileSync(rutaExcel, respaldo)
try {
    await libro.xlsx.writeFile(rutaExcel)
} catch (e) {
    console.log(`❌ No se pudo guardar el Excel (¿está abierto?): ${e instanceof Error ? e.message : e}`)
    process.exit(1)
}
console.log(`\n💾 ${actualizadas} fila/s actualizadas en ${path.basename(rutaExcel)} (respaldo: ${path.basename(respaldo)})`)
