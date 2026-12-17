// Copia de test/utils/plantilla-goes.ts para los scripts .mts (un .mts no puede importar los .ts de
// test/ en todas las versiones de Node). Si cambia una, cambie la otra.
import JSZip from 'jszip'
import fs from 'fs'

// Arma un Word a partir de la plantilla institucional (Plantilla_Reporte_GOES.docx):
// conserva portada, logo, encabezado, pie y estilos; llena Proyecto, Fecha y
// Elaborado por; cambia "[Título del reporte]" y "[Nombre de la institución /
// unidad]"; borra los apartados de ejemplo "[CASO DE PRUEBA 1]" y pone en su
// lugar el contenido que llega en "bloques" (títulos, párrafos, viñetas,
// tablas e imágenes) con los estilos de la propia plantilla.

export type Bloque =
    | { tipo: 'titulo1' | 'titulo2', texto: string }
    | { tipo: 'parrafo', texto: string, negrita?: boolean, cursiva?: boolean, color?: string, tam?: number }
    | { tipo: 'vinetas', textos: string[] }
    | { tipo: 'tabla', anchos: number[], encabezado?: string[], filas: Celda[][], primeraColumnaEtiqueta?: boolean }
    | { tipo: 'imagen', datos: Buffer, ancho: number, alto: number, nombre: string }
    | { tipo: 'salto' }

// Una celda: texto simple, o con formato / color de fondo / enlace.
// texto puede traer saltos de línea (\n): se muestran como líneas dentro de la celda.
export type Celda = string | { texto: string, negrita?: boolean, relleno?: string, enlace?: string }

export interface DatosReporte {
    proyecto: string            // AGENTE CREA TU SAS
    fecha: string               // 25/11/2026
    elaboradoPor: string        // Leyla Guzmán
    tituloEncabezado: string    // QA - Casos de prueba · Agente Crea tu SAS
    pie: string                 // Trámites Internos - QA · Gemini Enterprise
    bloques: Bloque[]
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const NAVY = '1B365D', TEXTO = '262626'

// Id del estilo por su nombre (en una plantilla en español "heading 1" es "Ttulo1").
function idEstilo(estilos: string, nombre: string, porDefecto: string): string {
    const m = [...estilos.matchAll(/<w:style [^>]*w:styleId="([^"]+)"[^>]*>\s*<w:name w:val="([^"]+)"/g)]
        .find(x => x[2].toLowerCase() === nombre)
    return m ? m[1] : porDefecto
}

// Reescribe los párrafos cuyo texto (unido, aunque Word lo parta en varios
// trozos) coincide con "viejo": deja un solo trozo con el texto nuevo y el
// formato del primero; opcionalmente quita la cursiva y el gris del marcador.
function reemplazarParrafos(xml: string, cambios: { viejo: string, nuevo: string, limpiarFormato?: boolean }[]): string {
    return xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, p => {
        const texto = [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map(m => m[1]).join('')
        const cambio = cambios.find(c => texto.includes(esc(c.viejo)) || texto.includes(c.viejo))
        if (!cambio) return p
        const nuevoTexto = texto.replace(esc(cambio.viejo), esc(cambio.nuevo)).replace(cambio.viejo, esc(cambio.nuevo))
        const pPr = p.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? ''
        let rPr = p.match(/<w:r(?: [^>]*)?>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/)?.[1] ?? ''
        if (cambio.limpiarFormato) {
            rPr = rPr.replace(/<w:i\/>|<w:iCs\/>/g, '').replace(/<w:color w:val="[^"]+"\/>/, `<w:color w:val="${TEXTO}"/>`)
        }
        const apertura = p.match(/^<w:p[^>]*>/)![0]
        return `${apertura}${pPr}<w:r>${rPr}<w:t xml:space="preserve">${nuevoTexto}</w:t></w:r></w:p>`
    })
}

export async function generarConPlantilla(rutaPlantilla: string, datos: DatosReporte): Promise<Buffer> {
    const zip = await JSZip.loadAsync(fs.readFileSync(rutaPlantilla))
    const leer = (n: string) => zip.file(n)!.async('string')
    let doc = await leer('word/document.xml')
    let rels = await leer('word/_rels/document.xml.rels')
    let tipos = await leer('[Content_Types].xml')
    const estilos = await leer('word/styles.xml')
    const T1 = idEstilo(estilos, 'heading 1', 'Heading1')
    const T2 = idEstilo(estilos, 'heading 2', 'Heading2')
    const LISTA = idEstilo(estilos, 'list paragraph', 'ListParagraph')

    // 1. Portada: quitar corchetes y llenar la tabla.
    doc = reemplazarParrafos(doc, [
        { viejo: '[PRODUCTOS INTERNOS - QA]', nuevo: 'TRÁMITES INTERNOS - QA' },
        { viejo: '[AGENTE GEMINI ENTERPRISE]', nuevo: 'AGENTE GEMINI ENTERPRISE' },
        { viejo: '[QA - CASOS DE PRUEBA]', nuevo: 'QA - CASOS DE PRUEBA' },
        { viejo: '[AGENTE CREA TU SAS ]', nuevo: datos.proyecto, limpiarFormato: true },
        { viejo: '[DD/MM/AAAA]', nuevo: datos.fecha, limpiarFormato: true },
        { viejo: '[Leyla Guzmán]', nuevo: datos.elaboradoPor, limpiarFormato: true }
    ])

    // 2. Encabezados y pies de página.
    // Aquí se cambia SOLO el texto del marcador, sin tocar el resto del párrafo:
    // el encabezado y el pie tienen tabulaciones y los campos "Página X de Y".
    for (const nombre of Object.keys(zip.files).filter(n => /^word\/(header|footer)\d*\.xml$/.test(n))) {
        let xml = await leer(nombre)
        for (const [viejo, nuevo] of [['[Título del reporte]', datos.tituloEncabezado], ['[Nombre de la institución / unidad]', datos.pie]]) {
            xml = xml.includes(`>${esc(viejo)}<`)
                ? xml.replace(`>${esc(viejo)}<`, `>${esc(nuevo)}<`)
                : reemplazarParrafos(xml, [{ viejo, nuevo }])
        }
        zip.file(nombre, xml)
    }

    // 3. Contenido: se arma en XML con los estilos de la plantilla.
    let idRel = 900, idImg = 900
    const nuevaRel = (tipo: string, destino: string, externo = false) => {
        const id = `rIdQA${idRel++}`
        rels = rels.replace('</Relationships>', `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${tipo}" Target="${esc(destino)}"${externo ? ' TargetMode="External"' : ''}/></Relationships>`)
        return id
    }
    const run = (texto: string, o: { negrita?: boolean, cursiva?: boolean, color?: string, tam?: number } = {}) =>
        `<w:r><w:rPr>${o.negrita ? '<w:b/><w:bCs/>' : ''}${o.cursiva ? '<w:i/><w:iCs/>' : ''}${o.color ? `<w:color w:val="${o.color}"/>` : ''}${o.tam ? `<w:sz w:val="${o.tam * 2}"/><w:szCs w:val="${o.tam * 2}"/>` : ''}</w:rPr><w:t xml:space="preserve">${texto.split('\n').map(esc).join('</w:t><w:br/><w:t xml:space="preserve">')}</w:t></w:r>`
    const parrafo = (contenido: string, pPr = '<w:spacing w:after="80"/>') => `<w:p><w:pPr>${pPr}</w:pPr>${contenido}</w:p>`
    const enlace = (texto: string, url: string, tam: number) =>
        `<w:hyperlink r:id="${nuevaRel('hyperlink', url, true)}"><w:r><w:rPr><w:color w:val="1F5FAD"/><w:u w:val="single"/><w:sz w:val="${tam * 2}"/><w:szCs w:val="${tam * 2}"/></w:rPr><w:t xml:space="preserve">${esc(texto)}</w:t></w:r></w:hyperlink>`

    function tabla(b: Extract<Bloque, { tipo: 'tabla' }>): string {
        const tw = (pulg: number) => Math.round(pulg * 1440)
        const celda = (c: Celda, ancho: number, o: { encabezado?: boolean, etiqueta?: boolean }) => {
            const v = typeof c === 'string' ? { texto: c } : c
            const relleno = o.encabezado ? NAVY : v.relleno ?? (o.etiqueta ? 'F2F5F9' : undefined)
            const tam = o.encabezado ? 9 : 10
            const contenido = v.enlace
                ? enlace(v.texto, v.enlace, tam)
                : run(v.texto, { negrita: o.encabezado || o.etiqueta || v.negrita, color: o.encabezado ? 'FFFFFF' : o.etiqueta ? NAVY : undefined, tam })
            return `<w:tc><w:tcPr><w:tcW w:w="${tw(ancho)}" w:type="dxa"/><w:tcBorders>${['top', 'left', 'bottom', 'right'].map(l => `<w:${l} w:val="single" w:sz="4" w:space="0" w:color="D0D7E2"/>`).join('')}</w:tcBorders>${relleno ? `<w:shd w:val="clear" w:color="auto" w:fill="${relleno}"/>` : ''}<w:tcMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tcMar></w:tcPr>${parrafo(contenido, '<w:spacing w:after="0"/>')}</w:tc>`
        }
        const filas = [
            ...(b.encabezado ? [`<w:tr><w:trPr><w:tblHeader/></w:trPr>${b.encabezado.map((t, i) => celda(t, b.anchos[i], { encabezado: true })).join('')}</w:tr>`] : []),
            ...b.filas.map(f => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${f.map((c, i) => celda(c, b.anchos[i], { etiqueta: b.primeraColumnaEtiqueta && i === 0 })).join('')}</w:tr>`)
        ]
        const total = b.anchos.reduce((a, x) => a + tw(x), 0)
        return `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblLook w:val="04A0"/></w:tblPr><w:tblGrid>${b.anchos.map(a => `<w:gridCol w:w="${tw(a)}"/>`).join('')}</w:tblGrid>${filas.join('')}</w:tbl>${parrafo('', '<w:spacing w:after="60"/>')}`
    }

    function imagen(b: Extract<Bloque, { tipo: 'imagen' }>): string {
        const n = idImg++
        const archivo = `media/qa_${n}.jpg`
        zip.file(`word/${archivo}`, b.datos)
        if (!/Extension="jpe?g"/i.test(tipos)) tipos = tipos.replace('<Default Extension="xml"', '<Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="xml"')
        const rid = nuevaRel('image', archivo)
        const cx = Math.round(6.5 * 914400), cy = Math.round(cx * b.alto / b.ancho)
        return `<w:p><w:pPr><w:spacing w:after="120"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="${esc(b.nombre)}" descr="Captura de pantalla completa"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="qa_${n}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
    }

    const cuerpo = datos.bloques.map(b => {
        switch (b.tipo) {
            case 'titulo1': return `<w:p><w:pPr><w:pStyle w:val="${T1}"/></w:pPr>${run(b.texto)}</w:p>`
            case 'titulo2': return `<w:p><w:pPr><w:pStyle w:val="${T2}"/></w:pPr>${run(b.texto)}</w:p>`
            case 'parrafo': return parrafo(run(b.texto, { negrita: b.negrita, cursiva: b.cursiva, color: b.color, tam: b.tam ?? 10.5 }))
            case 'vinetas': return b.textos.map(t => parrafo(run(`•  ${t}`, { tam: 10.5 }), `<w:pStyle w:val="${LISTA}"/><w:spacing w:after="40"/>`)).join('')
            case 'tabla': return tabla(b)
            case 'imagen': return imagen(b)
            // Salto de página como «página nueva antes de este párrafo»: si la página
            // anterior ya estaba llena, no deja una hoja en blanco de por medio.
            case 'salto': return '<w:p><w:pPr><w:pageBreakBefore/><w:spacing w:before="0" w:after="0"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>'
        }
    }).join('')

    // 4. Quitar los apartados de ejemplo y poner el contenido en su lugar
    //    (desde el primer título hasta la configuración final de la sección).
    const primerTitulo = doc.search(new RegExp(`<w:p[ >](?:(?!</w:p>)[\\s\\S])*?<w:pStyle w:val="${T1}"/>`))
    const finCuerpo = doc.lastIndexOf('<w:sectPr')
    if (primerTitulo < 0 || finCuerpo < 0) throw new Error('La plantilla no tiene el apartado [CASO DE PRUEBA 1] con estilo Título 1')
    doc = doc.slice(0, primerTitulo) + cuerpo + doc.slice(finCuerpo)

    zip.file('word/document.xml', doc)
    zip.file('word/_rels/document.xml.rels', rels)
    zip.file('[Content_Types].xml', tipos)
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
