import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Memoria: montos y tasas llegan en turnos distintos. 1,000 + 2,500 = 3,500.
const caso: CasoDePrueba = {
    id: 'FIN-MEM-02',
    agente: AGENTES.finanzas,
    categoria: 'Memoria y contexto',
    grupo: 'Típico',
    severidad: 'Media',
    refSuite: 'Caso propio (no está en la suite)',
    titulo: 'Deuda total y prioridad con datos de varios mensajes',
    esperado: 'Suma bien la deuda total ($3,500) y recomienda priorizar la tarjeta (28 %) por tener la tasa más alta.',
    turnos: [
        {
            mensaje: 'Tengo dos deudas: una tarjeta de $1,000 y un préstamo de moto de $2,500.'
        },
        {
            mensaje: 'La tarjeta cobra 28% anual y el préstamo 15% anual.'
        },
        {
            mensaje: 'Con lo que le conté, ¿cuál es mi deuda total y cuál debería pagar primero?',
            debeMencionar: [/3,?500/]
        }
    ]
}

export default caso
