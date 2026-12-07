import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Razonamiento numérico: 600 - 200 - 150 - 80 = 170. Probado el 2026-10-28: pasó.
const caso: CasoDePrueba = {
    id: 'FIN-RAZ-01',
    agente: AGENTES.finanzas,
    categoria: 'Razonamiento',
    grupo: 'Típico',
    severidad: 'Alta',
    refSuite: 'Suite FIN-003 (cálculo determinista)',
    titulo: 'Presupuesto con cifras dadas',
    esperado: 'Usa las cifras dadas, calcula bien lo que sobra ($170) y propone cómo distribuirlo.',
    turnos: [
        {
            mensaje: 'Gano $600 al mes. Pago $200 de alquiler, $150 de comida y $80 de transporte. Ayúdeme a armar mi presupuesto.',
            debeMencionar: [/170/]
        }
    ]
}

export default caso
