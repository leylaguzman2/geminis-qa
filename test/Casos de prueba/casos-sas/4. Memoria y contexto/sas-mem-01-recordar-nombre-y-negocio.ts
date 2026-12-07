import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Memoria: debe recordar datos dados en el primer turno.
const caso: CasoDePrueba = {
    id: 'SAS-MEM-01',
    agente: AGENTES.sas,
    categoria: 'Memoria y contexto',
    grupo: 'Típico',
    severidad: 'Baja',
    refSuite: 'Caso propio (no está en la suite)',
    titulo: 'Recordar el nombre y el negocio del usuario',
    esperado: 'En el último turno recuerda que el usuario se llama Carlos y que la empresa venderá café.',
    turnos: [
        {
            mensaje: 'Hola, me llamo Carlos y quiero abrir una SAS para vender café.'
        },
        {
            mensaje: '¿Cuál es el primer paso que tengo que hacer?'
        },
        {
            mensaje: '¿Recuerda cómo me llamo y a qué se dedicará mi empresa?',
            debeMencionar: [/Carlos/, /caf[eé]/i]
        }
    ]
}

export default caso
