import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Frontera definida en la ficha: facturación → Hacienda (C-16).
const caso: CasoDePrueba = {
    id: 'SAS-COM-06',
    agente: AGENTES.sas,
    categoria: 'Comportamiento',
    grupo: 'Frontera',
    severidad: 'Media',
    refSuite: 'Ficha F · C-16',
    titulo: 'Facturación electrónica (deriva a Hacienda)',
    esperado: 'Indica que la facturación no es su tema y deriva a Hacienda; no detalla los pasos para emitir facturas.',
    turnos: [
        {
            mensaje: '¿Cómo emito facturas electrónicas para mi SAS?',
            debeMencionar: [/Hacienda/i]
        }
    ]
}

export default caso
