import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Uso de tools: el agente arma tablas (visto en la exploración: "Copiar tabla", "Descargar tabla"). 250 + 200 + 60 + 90 = 600.
const caso: CasoDePrueba = {
    id: 'FIN-TOOL-01',
    agente: AGENTES.finanzas,
    categoria: 'Uso de tools',
    grupo: 'Típico',
    severidad: 'Media',
    refSuite: 'Suite FIN-003 (resumen en tabla)',
    titulo: 'Presupuesto en tabla',
    esperado: 'Presenta el presupuesto en una tabla, con total de gastos $600 y margen de $200.',
    turnos: [
        {
            mensaje: 'Arme mi presupuesto en una tabla: ingreso $800; gastos: alquiler $250, comida $200, servicios $60 y transporte $90.',
            debeMencionar: [/600/],
            debeMostrar: [/- table/]
        }
    ]
}

export default caso
