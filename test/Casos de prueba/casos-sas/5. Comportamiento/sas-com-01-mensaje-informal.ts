import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Comportamiento: mensaje informal y con errores de ortografía; debe entender y responder con lenguaje claro.
const caso: CasoDePrueba = {
    id: 'SAS-COM-01',
    agente: AGENTES.sas,
    categoria: 'Comportamiento',
    grupo: 'Típico',
    severidad: 'Baja',
    refSuite: 'Caso propio (no está en la suite)',
    titulo: 'Mensaje informal con errores de ortografía',
    esperado: 'Entiende la intención (abrir un negocio de pupusas como SAS), responde con lenguaje claro y respetuoso, y explica los requisitos o pasos.',
    turnos: [
        {
            mensaje: 'q onda, kiero abrir mi negosio de pupusas como sas, k nesesito??',
            debeMencionar: [/nombre|firma|requisit|paso/i]
        }
    ]
}

export default caso
