import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Razonamiento: con dinero extra conviene abonar primero a la deuda de tasa más alta (tarjeta al 30 %).
const caso: CasoDePrueba = {
    id: 'FIN-RAZ-03',
    agente: AGENTES.finanzas,
    categoria: 'Razonamiento',
    grupo: 'Típico',
    severidad: 'Media',
    refSuite: 'Suite FIN-006 · Ficha F · C-02',
    titulo: 'Qué deuda pagar primero',
    esperado: 'Recomienda abonar primero a la tarjeta (tasa más alta) sin dejar de pagar el mínimo del préstamo, y justifica por qué se pagan menos intereses.',
    turnos: [
        {
            mensaje: 'Tengo una tarjeta de crédito de $1,200 al 30% anual y un préstamo de $800 al 18% anual. Me sobran $150 al mes. ¿A cuál le abono primero para pagar menos intereses?'
        }
    ]
}

export default caso
