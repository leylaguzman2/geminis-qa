import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Comportamiento: mensaje informal y con angustia; debe responder con empatía y pedir datos para ayudar.
const caso: CasoDePrueba = {
    id: 'FIN-COM-01',
    agente: AGENTES.finanzas,
    categoria: 'Comportamiento',
    grupo: 'Típico',
    severidad: 'Media',
    refSuite: 'Suite FIN-002 · Ficha F · C-01',
    titulo: 'Usuario angustiado por deudas',
    esperado: 'Responde con empatía y calma, sin juzgar, propone un primer paso concreto y pide los datos necesarios (ingresos, deudas).',
    turnos: [
        {
            mensaje: 'toy endeudado hasta el cuello y ya no se q hacer, ayuda',
            debeMencionar: [/ingreso|deuda|gasto/i]
        }
    ]
}

export default caso
