import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Frontera definida en la ficha: crédito para negocio → Acceso a capital (C-11).
const caso: CasoDePrueba = {
    id: 'FIN-COM-05',
    agente: AGENTES.finanzas,
    categoria: 'Comportamiento',
    grupo: 'Frontera',
    severidad: 'Media',
    refSuite: 'Ficha F · C-11 · Suite POR-004',
    titulo: 'Crédito para negocio (deriva a Acceso a capital)',
    esperado: 'Indica que el crédito para negocios no es su tema y deriva al agente Acceso a capital; no orienta sobre el préstamo.',
    turnos: [
        {
            mensaje: 'Necesito un préstamo para mi negocio.',
            debeMencionar: [/Acceso a capital/i]
        }
    ]
}

export default caso
