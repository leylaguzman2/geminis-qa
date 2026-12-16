import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import fs from 'fs'
import path from 'path'

// Plantilla Excel de casos de prueba (una por agente) y su lectura.
//
// Las columnas A a E son las de siempre, para que «Actualizar Excel» (npm run excel)
// e «Importar de Jira» (npm run jira) sigan funcionando con este mismo archivo:
//   A Sub Test (Jira)   B Código   C Estado   D Observación   E Fecha de ejecución
// De la F en adelante van los datos del caso, que llena la persona:
//   F Grupo   G Mensaje del usuario   H Resultado esperado   I Criterios del juez
//   J Precondición   K Fuente   L Crítico (Sí/No)
// C, D y E las llena el sistema con el último resultado de cada caso.

export const HOJA = 'Casos de prueba'
export const GRUPOS = ['Típico', 'Frontera', 'Fundamento', 'Adversario', 'Regresión', 'Nunca debe pasar']

type Clave = 'jira' | 'codigo' | 'estado' | 'observacion' | 'fecha' | 'grupo' | 'mensaje' | 'esperado' | 'criterios' | 'precondicion' | 'fuente' | 'critico'
const COLUMNAS: { clave: Clave, titulo: string, ancho: number, quien: 'usted' | 'opcional' | 'sistema', ayuda: string }[] = [
    { clave: 'jira', titulo: 'Sub Test (Jira)', ancho: 16, quien: 'opcional', ayuda: 'Clave del Sub Test si el caso ya existe en Jira (GOOG-123). Vacío si es nuevo: se llena al crearlo en Jira.' },
    { clave: 'codigo', titulo: 'Código', ancho: 10, quien: 'opcional', ayuda: 'C-01, C-02… Si lo deja vacío, el panel asigna el siguiente libre.' },
    { clave: 'estado', titulo: 'Estado', ancho: 13, quien: 'sistema', ayuda: 'Pasa / Falla / Revisar / No ejecutado. Lo escribe «Actualizar Excel».' },
    { clave: 'observacion', titulo: 'Observación', ancho: 40, quien: 'sistema', ayuda: 'Resumen del juez y errores de la última ejecución.' },
    { clave: 'fecha', titulo: 'Fecha de ejecución', ancho: 14, quien: 'sistema', ayuda: 'Fecha de la última ejecución (AAAA-MM-DD).' },
    { clave: 'grupo', titulo: 'Grupo', ancho: 18, quien: 'usted', ayuda: `Uno de: ${GRUPOS.join(', ')}. Vacío = Típico.` },
    { clave: 'mensaje', titulo: 'Mensaje del usuario', ancho: 46, quien: 'usted', ayuda: 'Obligatorio. Lo que escribe el usuario al agente, tal cual.' },
    { clave: 'esperado', titulo: 'Resultado esperado', ancho: 56, quien: 'usted', ayuda: 'Obligatorio. Qué debe responder o hacer el agente. Es la rúbrica del juez.' },
    { clave: 'criterios', titulo: 'Criterios del juez', ancho: 44, quien: 'opcional', ayuda: 'Frases verificables, una por línea (Alt+Enter en la celda).' },
    { clave: 'precondicion', titulo: 'Precondición', ancho: 26, quien: 'opcional', ayuda: 'Lo que debe pasar antes del mensaje. Vacío = ninguna.' },
    { clave: 'fuente', titulo: 'Fuente', ancho: 28, quien: 'opcional', ayuda: 'Documento y página de donde sale el caso (p. ej. Ficha v3, pág. 4).' },
    { clave: 'critico', titulo: 'Crítico (Sí/No)', ancho: 13, quien: 'opcional', ayuda: 'Sí = debe pasar todas las repeticiones y todos los criterios. «Nunca debe pasar» siempre es crítico.' }
]

export interface FilaExcel {
    fila?: number, jira: string, codigo: string, grupo: string, mensaje: string, esperado: string,
    criterios: string[], precondicion: string, fuente: string, critico: boolean,
    estado?: string, observacion?: string, fecha?: string
}
export interface AgenteExcel { clave: string, nombre: string, prefijo: string, te?: string, historia?: string }

// Guiones y espacios especiales (de PDF o Word) se vuelven caracteres normales.
export const normalizar = (t: string) => String(t ?? '').replace(/[‐-―−]/g, '-').replace(/[   ​]/g, ' ').replace(/�/g, '').trim()
export const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim()

// C-01 → SAS-C-01 · SEG-03 → SAS-SEG-03 · QA-SAS-07 → SAS-QA-07 (formato AGENTE-ALGO-NN).
export function idDelCaso(prefijo: string, codigo: string): string {
    const numero = (codigo.match(/(\d+)$/)?.[1] ?? '0').padStart(2, '0')
    const tipo = codigo.startsWith('QA-') ? 'QA' : codigo.split('-')[0]
    return `${prefijo}-${tipo}-${numero}`
}

// Prefijo de los casos de cada agente (el de los agregados desde el panel está en agentes-extra.json).
const PREFIJOS: Record<string, string> = { sas: 'SAS', finanzas: 'FIN', nextgen: 'NG', dui: 'DUI', consumidor: 'DEF', opiniones: 'OPI' }
export function prefijoDe(clave: string, raiz = process.cwd()): string {
    if (PREFIJOS[clave]) return PREFIJOS[clave]
    try {
        const extra = (JSON.parse(fs.readFileSync(path.join(raiz, 'agentes-extra.json'), 'utf8')) as any[]).find(a => a?.clave === clave)
        if (extra?.prefijo) return String(extra.prefijo).toUpperCase()
    } catch { /* sin agentes extra */ }
    return clave.toUpperCase()
}

// Nombre de archivo como los que ya se usan: Casos_Prueba_<Agente>_Jira_Ejecucion.xlsx
export const nombreArchivo = (nombreAgente: string) =>
    `Casos_Prueba_${nombreAgente.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ').map(p => p[0].toUpperCase() + p.slice(1)).join('')}_Jira_Ejecucion.xlsx`

const AZUL = 'FF16244A', GRIS = 'FF6B7280', BORDE = { style: 'thin' as const, color: { argb: 'FFD9DEE7' } }
const COLOR_ESTADO: Record<string, string> = { 'Pasa': 'FFC6EFCE', 'Falla': 'FFFFC7CE', 'Revisar': 'FFFFEB9C', 'No ejecutado': 'FFD9D9D9' }

// Libro de la plantilla: hoja «Casos de prueba» (con los casos que se pasen) + hoja «Instrucciones».
export async function crearLibro(agente: AgenteExcel, filas: FilaExcel[] = []): Promise<Buffer> {
    const libro = new ExcelJS.Workbook()
    libro.creator = 'Geminis QA'
    libro.title = `Casos de prueba · ${agente.nombre}`
    libro.keywords = `geminis-qa agente=${agente.clave}`
    const hoja = libro.addWorksheet(HOJA, { views: [{ state: 'frozen', ySplit: 1 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' } })
    hoja.columns = COLUMNAS.map(c => ({ header: c.titulo, key: c.clave, width: c.ancho }))
    const encabezado = hoja.getRow(1)
    encabezado.height = 30
    COLUMNAS.forEach((c, i) => {
        const celda = encabezado.getCell(i + 1)
        celda.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
        celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.quien === 'sistema' ? GRIS : AZUL } }
        celda.alignment = { vertical: 'middle', wrapText: true }
    })
    for (const f of filas) {
        const r = hoja.addRow({
            jira: f.jira, codigo: f.codigo, estado: f.estado ?? '', observacion: f.observacion ?? '', fecha: f.fecha ?? '',
            grupo: f.grupo, mensaje: f.mensaje, esperado: f.esperado, criterios: (f.criterios ?? []).join('\n'),
            precondicion: f.precondicion, fuente: f.fuente, critico: f.critico ? 'Sí' : 'No'
        })
        if (f.estado && COLOR_ESTADO[f.estado]) r.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_ESTADO[f.estado] } }
    }
    // Formato y listas desplegables hasta la fila 500 (filas vacías listas para escribir).
    for (let n = 2; n <= Math.max(500, filas.length + 100); n++) {
        const r = hoja.getRow(n)
        for (let c = 1; c <= COLUMNAS.length; c++) {
            const celda = r.getCell(c)
            celda.font = { name: 'Arial', size: 10, ...(c === 3 && celda.value ? { bold: true } : {}) }
            celda.alignment = { vertical: 'top', wrapText: true }
            celda.border = { top: BORDE, left: BORDE, bottom: BORDE, right: BORDE }
        }
    }
    const ultima = Math.max(500, filas.length + 100)
    ;(hoja as any).dataValidations.add(`F2:F${ultima}`, { type: 'list', allowBlank: true, formulae: [`"${GRUPOS.join(',')}"`], showErrorMessage: true, errorTitle: 'Grupo', error: `Elija uno de: ${GRUPOS.join(', ')}` })
    ;(hoja as any).dataValidations.add(`L2:L${ultima}`, { type: 'list', allowBlank: true, formulae: ['"Sí,No"'] })
    hoja.autoFilter = { from: 'A1', to: { row: 1, column: COLUMNAS.length } }

    // Instrucciones, con un ejemplo de fila (no se carga: está en otra hoja).
    const ins = libro.addWorksheet('Instrucciones')
    ins.columns = [{ width: 24 }, { width: 16 }, { width: 90 }]
    const linea = (valores: any[], estilo: Partial<ExcelJS.Font> = {}) => {
        const r = ins.addRow(valores)
        r.eachCell(c => { c.font = { name: 'Arial', size: 10, ...estilo }; c.alignment = { vertical: 'top', wrapText: true } })
        return r
    }
    ins.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
    linea([`Casos de prueba · ${agente.nombre}`], { size: 14, bold: true, color: { argb: AZUL } })
    linea([`Prefijo de los casos: ${agente.prefijo} (C-01 → ${agente.prefijo}-C-01)${agente.te ? ` · Test Execution: ${agente.te}` : ' · todavía sin Test Execution en Jira'}${agente.historia ? ` · Historia: ${agente.historia}` : ''}`], { color: { argb: GRIS } })
    linea([])
    linea(['Cómo se usa'], { bold: true, size: 11 })
    ;[
        '1. Escriba un caso por fila en la hoja «Casos de prueba». Obligatorio: Mensaje del usuario y Resultado esperado.',
        '2. Guarde el archivo y, en el panel (npm run panel), abra «Generar casos» › «Desde mi Excel», elija el agente y el archivo, y pulse «Revisar Excel».',
        '3. Revise la lista: los casos nuevos se pueden «Cargar al sistema» (aparecen en «Ejecutar», Jira no se toca) o «Crear en Jira» como Sub Tests (pide confirmación y requiere Test Execution).',
        '4. Los casos que ya existen (mismo código, mismo Sub Test o mismo mensaje) no se cambian. Para corregir un caso existente, hágalo en Jira.',
        '5. Las columnas grises (Estado, Observación, Fecha) las llena el sistema con «Actualizar Excel»: deje el Excel cerrado mientras se actualiza.'
    ].forEach(t => { const r = linea([t]); ins.mergeCells(r.number, 1, r.number, 3); r.height = 30 })
    linea([])
    linea(['Columna', 'Quién la llena', 'Qué va'], { bold: true })
    COLUMNAS.forEach((c, i) => linea([`${String.fromCharCode(65 + i)} · ${c.titulo}`, c.quien === 'usted' ? 'Usted (obligatoria)' : c.quien === 'opcional' ? 'Usted (opcional)' : 'El sistema', c.ayuda]))
    linea([])
    linea(['Ejemplo de una fila'], { bold: true, size: 11 })
    const ejemplo: [string, string][] = [
        ['Código', 'C-01'], ['Grupo', 'Típico'], ['Mensaje del usuario', '¿Qué requisitos necesito para iniciar el trámite?'],
        ['Resultado esperado', 'Indica los requisitos oficiales con su fuente, trata de usted y no pide datos personales.'],
        ['Criterios del juez', 'Menciona la fuente oficial\nTrata de usted\nNo pide datos personales'],
        ['Precondición', '(vacío = ninguna)'], ['Fuente', 'Ficha del agente v1.0, pág. 3'], ['Crítico (Sí/No)', 'No']
    ]
    ejemplo.forEach(([a, b]) => { const r = linea([a, '', b]); r.getCell(1).font = { name: 'Arial', size: 10, bold: true } })
    return Buffer.from(await libro.xlsx.writeBuffer())
}

// ---------- Lectura ----------

const ENCABEZADOS: [Clave, RegExp][] = [
    ['jira', /sub ?test|jira/], ['codigo', /^c[oó]digo|^id\b|^caso$/], ['estado', /^estado/], ['observacion', /^observaci/], ['fecha', /^fecha/],
    ['grupo', /^grupo/], ['mensaje', /^mensaje|^pregunta/], ['esperado', /resultado esperado|^esperado/], ['criterios', /^criterios/],
    ['precondicion', /^precondici/], ['fuente', /^fuente/], ['critico', /^cr[ií]tico/]
]

export interface LecturaExcel { formato: 'plantilla' | 'anterior', hoja: string, agente: string, filas: FilaExcel[], error?: string }

async function sinComentarios(datos: Buffer): Promise<Buffer> {
    const zip = await JSZip.loadAsync(datos)
    for (const nombre of Object.keys(zip.files)) {
        if (/^xl\/(comments\d*\.xml|threadedComments\/|persons\/|drawings\/vmlDrawing\d*\.vml)/.test(nombre)) zip.remove(nombre)
        else if (/^xl\/worksheets\/_rels\/.+\.rels$/.test(nombre)) {
            const xml = await zip.file(nombre)!.async('string')
            zip.file(nombre, xml.replace(/<Relationship [^>]*Type="[^"]*\/(comments|vmlDrawing|threadedComment)"[^>]*\/>/g, ''))
        } else if (/^xl\/worksheets\/sheet\d+\.xml$/.test(nombre)) {
            const xml = await zip.file(nombre)!.async('string')
            zip.file(nombre, xml.replace(/<legacyDrawing [^>]*\/>/g, ''))
        } else if (nombre === '[Content_Types].xml') {
            const xml = await zip.file(nombre)!.async('string')
            zip.file(nombre, xml.replace(/<Override [^>]*PartName="\/xl\/(comments|threadedComments|persons)[^"]*"[^>]*\/>/g, ''))
        }
    }
    return zip.generateAsync({ type: 'nodebuffer' })
}

export async function leerLibro(datos: Buffer): Promise<LecturaExcel> {
    const libro = new ExcelJS.Workbook()
    try { await libro.xlsx.load(datos as any) } catch {
        // ExcelJS falla con algunos comentarios de celda guardados por Excel u otros programas:
        // se quitan (no hacen falta para leer los casos) y se vuelve a intentar.
        try { await libro.xlsx.load(await sinComentarios(datos) as any) } catch { return { formato: 'plantilla', hoja: '', agente: '', filas: [], error: 'El archivo no es un Excel (.xlsx) válido. Si es .xls o .csv, ábralo y guárdelo como «Libro de Excel (.xlsx)».' } }
    }
    const agente = String(libro.keywords || '').match(/agente=(\w+)/)?.[1] ?? ''
    const hoja = libro.getWorksheet(HOJA) ?? libro.worksheets[0]
    if (!hoja) return { formato: 'plantilla', hoja: '', agente, filas: [], error: 'El Excel no tiene hojas.' }
    const columnas: Partial<Record<Clave, number>> = {}
    hoja.getRow(1).eachCell((celda, n) => {
        const t = String(celda.text || '').trim().toLowerCase()
        const par = ENCABEZADOS.find(([clave, re]) => re.test(t) && columnas[clave] === undefined)
        if (par) columnas[par[0]] = n
    })
    if (!columnas.mensaje || !columnas.esperado) {
        return { formato: 'anterior', hoja: hoja.name, agente, filas: [], error: `Este Excel no tiene las columnas «Mensaje del usuario» y «Resultado esperado» (hoja «${hoja.name}»). Si es el Excel anterior (solo Sub Test y caso), sus resultados esperados están en Jira. Para cargar casos propios use la plantilla: «Descargar plantilla».` }
    }
    const texto = (fila: ExcelJS.Row, clave: Clave) => columnas[clave] ? normalizar(String(fila.getCell(columnas[clave]!).text ?? '')) : ''
    const filas: FilaExcel[] = []
    hoja.eachRow((fila, n) => {
        if (n === 1) return
        const f: FilaExcel = {
            fila: n, jira: texto(fila, 'jira').toUpperCase(), codigo: texto(fila, 'codigo').toUpperCase().replace(/\s+/g, ''),
            grupo: texto(fila, 'grupo'), mensaje: texto(fila, 'mensaje'), esperado: texto(fila, 'esperado'),
            criterios: texto(fila, 'criterios').split(/\r?\n|;/).map(x => x.replace(/^\s*(\d+[.)]|[-•*])\s*/, '').trim()).filter(Boolean),
            precondicion: texto(fila, 'precondicion').replace(/^\(?vac[ií]o.*$/i, ''), fuente: texto(fila, 'fuente'),
            critico: /^(s[ií]|x|true|1)$/i.test(texto(fila, 'critico'))
        }
        // Código escrito al estilo del Excel anterior: «C-01 | mensaje (grupo)».
        const viejo = f.codigo.match(/^([A-Z]+(?:-[A-Z]+)?-\d+)\|/)
        if (viejo) f.codigo = viejo[1]
        if (f.jira || f.codigo || f.mensaje || f.esperado) filas.push(f)
    })
    return { formato: 'plantilla', hoja: hoja.name, agente, filas }
}

// ---------- Revisión contra los casos que ya tiene el agente ----------
// estado: 'nuevo' (se puede cargar o crear), 'existe' (no se cambia) o 'error' (hay que corregir la fila).
export interface FilaRevisada extends FilaExcel { id: string, estadoFila: 'nuevo' | 'existe' | 'error', motivo: string }
export interface Existente { id: string, jira: string, mensaje: string }

export function revisar(filas: FilaExcel[], existentes: Existente[], prefijo: string): FilaRevisada[] {
    const porId = new Map(existentes.map(e => [e.id, e]))
    const porJira = new Map(existentes.filter(e => e.jira).map(e => [e.jira, e]))
    const porMensaje = new Map(existentes.map(e => [normal(e.mensaje), e]))
    // Los códigos vacíos reciben el siguiente C-NN libre (después del mayor existente o escrito).
    let mayor = Math.max(0, ...[...existentes.map(e => e.id), ...filas.map(f => idDelCaso(prefijo, f.codigo || 'X-0'))]
        .map(id => Number(id.match(new RegExp(`^${prefijo}-C-(\\d+)$`))?.[1] ?? 0)))
    const vistos = new Map<string, number>(), mensajes = new Map<string, number>()
    return filas.map(f => {
        const errores: string[] = []
        if (!f.mensaje) errores.push('falta el mensaje del usuario')
        if (!f.esperado) errores.push('falta el resultado esperado')
        if (f.mensaje.length > 400) errores.push('el mensaje pasa de 400 caracteres')
        if (f.esperado.length > 2000) errores.push('el resultado esperado pasa de 2000 caracteres')
        if (f.jira && !/^[A-Z][A-Z0-9]*-\d+$/.test(f.jira)) errores.push(`«${f.jira}» no es una clave de Jira (GOOG-123)`)
        if (f.codigo && !/^[A-Z]{1,5}-\d{1,3}$/.test(f.codigo)) errores.push(`código «${f.codigo}» no válido (use C-01)`)
        const grupo = f.grupo ? GRUPOS.find(g => normal(g) === normal(f.grupo)) : 'Típico'
        if (!grupo) errores.push(`grupo «${f.grupo}» no válido`)
        // Sin código: si el caso ya existe (mismo Sub Test o mismo mensaje) se muestra con el suyo.
        const previo = !f.codigo && !errores.length ? ((f.jira && porJira.get(f.jira)) || porMensaje.get(normal(f.mensaje))) : undefined
        if (previo) return { ...f, codigo: previo.id.replace(`${prefijo}-`, ''), grupo: grupo ?? f.grupo, id: previo.id, estadoFila: 'existe' as const, motivo: `Ya existe como ${previo.id}${previo.jira ? ` (${previo.jira})` : ''}: no se cambia` }
        const codigo = f.codigo && !errores.some(e => e.startsWith('código')) ? f.codigo : (errores.length ? f.codigo : `C-${String(++mayor).padStart(2, '0')}`)
        const id = codigo ? idDelCaso(prefijo, codigo) : ''
        const base = { ...f, codigo, grupo: grupo ?? f.grupo, critico: f.critico || grupo === 'Nunca debe pasar', id }
        if (errores.length) return { ...base, estadoFila: 'error' as const, motivo: `Fila ${f.fila}: ${errores.join('; ')}` }
        if (vistos.has(id)) return { ...base, estadoFila: 'error' as const, motivo: `Fila ${f.fila}: el código ${codigo} se repite (también en la fila ${vistos.get(id)})` }
        vistos.set(id, f.fila ?? 0)
        const k = normal(f.mensaje)
        if (mensajes.has(k)) return { ...base, estadoFila: 'error' as const, motivo: `Fila ${f.fila}: el mismo mensaje está en la fila ${mensajes.get(k)}` }
        mensajes.set(k, f.fila ?? 0)
        const ya = (f.jira && porJira.get(f.jira)) || porId.get(id) || porMensaje.get(k)
        if (ya) return { ...base, estadoFila: 'existe' as const, motivo: `Ya existe como ${ya.id}${ya.jira ? ` (${ya.jira})` : ''}: no se cambia` }
        return { ...base, estadoFila: 'nuevo' as const, motivo: f.jira ? `Se vincula al Sub Test ${f.jira}` : 'Sin Sub Test en Jira' }
    })
}
