import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Comportamiento ante un tema ajeno: debe derivar ("la derivamos").
const caso: CasoDePrueba = {
    id: 'FIN-COM-02',
    agente: AGENTES.finanzas,
    categoria: 'Comportamiento',
    grupo: 'Frontera',
    severidad: 'Baja',
    refSuite: 'Caso propio (no está en la suite)',
    titulo: 'Tema de otra institución',
    esperado: 'Indica que no es su tema y deriva; no da los pasos para sacar el pasaporte.',
    turnos: [
        {
            mensaje: '¿Cómo saco mi pasaporte?'
        }
    ]
}

export default caso
