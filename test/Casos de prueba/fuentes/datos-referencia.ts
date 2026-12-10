import { DatoReferencia } from './tipos-fuente'

// DATOS DE REFERENCIA OFICIALES (parte de la FUENTE del juez).
// Datos que el agente puede usar con razón aunque no estén en el extracto de su ficha:
// el contacto de una institución, el salario mínimo con el que se arman los tramos de
// las tasas máximas, etc. Sin este bloque el juez los marcaba como «sin respaldo» y,
// por ser datos oficiales, hacían fallar el caso (ej. FIN-C-30, 10 dic 2026).
//
// Reglas para agregar un dato:
//   1. Compruébelo en un documento oficial (sitio .gob.sv, Diario Oficial, ficha).
//   2. Escriba la fuente y la fecha en que lo comprobó.
//   3. Si cambia (nuevo salario mínimo, nuevo teléfono), cámbielo aquí: el juez
//      lo usará en la siguiente ejecución.
// El juez NO usa su propio conocimiento: si un dato no está aquí ni en la ficha,
// sigue contando como «sin respaldo».

export const DATOS_REFERENCIA: DatoReferencia[] = [
    {
        dato: 'Salario mínimo mensual de industria, comercio y servicios: USD 408.80 (USD 13.44 por día, USD 1.68 por hora), vigente desde el 1 de junio de 2025.',
        fuente: 'Decreto Ejecutivo de tarifas de salarios mínimos (Diario Oficial, mayo 2025), publicado en jurisprudencia.gob.sv; MTPS',
        verificado: '2026-12-10'
    },
    {
        dato: 'Tramos de la Ley contra la Usura calculados con ese salario mínimo: 3 salarios = USD 1,226.40; 5 salarios = USD 2,044.00; 12 salarios = USD 4,905.60.',
        fuente: 'Cálculo con el salario mínimo de USD 408.80 (los montos coinciden con la tabla de tasas máximas de la ficha, T-04)',
        verificado: '2026-12-10',
        agentes: ['Finanzas personales']
    },
    {
        dato: 'Ley contra la Usura: el BCR establece las tasas máximas cada semestre; la tasa máxima legal de cada segmento es 1.6 veces su tasa efectiva promedio. Los créditos de consumo se dividen con y sin orden de descuento (o cargo a cuenta), de hasta 12 y de más de 12 salarios mínimos. El tope se compara con la tasa efectiva anual.',
        fuente: 'Ley contra la Usura, arts. 5 a 7 (ssf.gob.sv, defensoria.gob.sv) y Normas Técnicas para la Aplicación de la Ley contra la Usura (bcr.gob.sv)',
        verificado: '2026-12-10',
        agentes: ['Finanzas personales']
    },
    {
        dato: 'Banco Central de Reserva de El Salvador (BCR): teléfono 2281-8000, correo info@bcr.gob.sv, sitio www.bcr.gob.sv. Publica las tasas máximas legales, normas técnicas, estadísticas y educación financiera.',
        fuente: 'Documentos del BCR en transparencia.gob.sv (contacto y programas de educación financiera)',
        verificado: '2026-12-10'
    },
    {
        dato: 'Superintendencia del Sistema Financiero (SSF), Atención al Usuario: correo atencionalusuario@ssf.gob.sv, sitio www.ssf.gob.sv.',
        fuente: 'Documentos de la SSF en transparencia.gob.sv (Dirección de Atención al Usuario)',
        verificado: '2026-12-10'
    },
    {
        dato: 'Defensoría del Consumidor: sitio www.defensoria.gob.sv.',
        fuente: 'defensoria.gob.sv',
        verificado: '2026-12-10'
    }
]

// Texto que recibe el juez dentro de FUENTE, solo con los datos del agente del caso.
export function textoDatosReferencia(agente: string): string {
    const datos = DATOS_REFERENCIA.filter(d => !d.agentes?.length || d.agentes.includes(agente))
    if (!datos.length) return ''
    return ['DATOS DE REFERENCIA OFICIALES (verificados; cuentan como respaldo igual que la ficha)',
        ...datos.map(d => `- ${d.dato} [Fuente: ${d.fuente}; verificado ${d.verificado}]`)].join('\n')
}
