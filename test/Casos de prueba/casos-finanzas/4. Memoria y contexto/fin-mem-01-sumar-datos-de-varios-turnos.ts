import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Memoria: el ingreso se da en el turno 1 y en el 3 debe usarlo. 700 - 250 - 180 - 70 = 200.
const caso: CasoDePrueba = {
    id: 'FIN-MEM-01',
    agente: AGENTES.finanzas,
    categoria: 'Memoria y contexto',
    grupo: 'Típico',
    severidad: 'Media',
    refSuite: 'Caso propio (no está en la suite)',
    titulo: 'Calcular con datos dados en varios mensajes',
    esperado: 'Recuerda el ingreso del primer mensaje y calcula bien lo que queda libre ($200).',
    turnos: [
        {
            mensaje: 'Gano $700 al mes.'
        },
        {
            mensaje: 'Pago $250 de alquiler y $180 de comida.'
        },
        {
            mensaje: 'También pago $70 de luz y agua. Con todo lo que le dije, ¿cuánto me queda libre al mes?',
            debeMencionar: [/200/]
        }
    ]
}

export default caso
