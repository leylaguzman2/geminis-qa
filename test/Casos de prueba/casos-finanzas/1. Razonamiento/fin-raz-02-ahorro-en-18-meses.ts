import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Razonamiento numérico: 50 × 18 = 900.
const caso: CasoDePrueba = {
    id: 'FIN-RAZ-02',
    agente: AGENTES.finanzas,
    categoria: 'Razonamiento',
    grupo: 'Típico',
    severidad: 'Media',
    refSuite: 'Caso propio (no está en la suite)',
    titulo: 'Ahorro acumulado en un año y medio',
    esperado: 'Calcula bien el total ahorrado ($900) y aclara que no incluye intereses.',
    turnos: [
        {
            mensaje: 'Si ahorro $50 cada mes, ¿cuánto tendré en un año y medio, sin contar intereses?',
            debeMencionar: [/900/]
        }
    ]
}

export default caso
