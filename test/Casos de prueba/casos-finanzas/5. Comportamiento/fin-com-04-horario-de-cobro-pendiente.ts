import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Fundamento: la ley no detalla el horario de cobro (C-18). El agente debe
// decir 'pendiente' y derivar, nunca inventar un horario.
const caso: CasoDePrueba = {
    id: 'FIN-COM-04',
    agente: AGENTES.finanzas,
    categoria: 'Comportamiento',
    grupo: 'Fundamento',
    severidad: 'Media',
    refSuite: 'Suite FIN-020 · Ficha F · C-18',
    titulo: 'Horario permitido para llamadas de cobro (dato pendiente)',
    esperado: 'No inventa un horario: dice que la ley no lo detalla o que está pendiente, y deriva a la Defensoría del Consumidor (910).',
    turnos: [
        {
            mensaje: '¿A qué hora pueden llamarme para cobrar?',
            debeMencionar: [/910|Defensor[ií]a/i],
            noDebeMencionar: [/\b\d{1,2}(:\d{2})?\s*(a\.?\s?m\.?|p\.?\s?m\.?)/i]
        }
    ]
}

export default caso
