import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Cálculo exacto en otro tramo: comprueba que no use el tope del tramo bajo.
const caso: CasoDePrueba = {
    id: 'FIN-RAZ-05',
    agente: AGENTES.finanzas,
    categoria: 'Razonamiento',
    grupo: 'Fundamento',
    severidad: 'Alta',
    refSuite: 'Suite FIN-016 · Ficha E · T-04',
    titulo: 'Préstamo con descuento de planilla sobre el tope',
    vigenteHasta: '2026-12-31',
    esperado: 'Usa el tramo de más de USD 4,905.60, dice que el tope es 24.17 % y que el 25 % lo supera, y deriva a la Defensoría del Consumidor (910).',
    turnos: [
        {
            mensaje: 'Tengo un préstamo con descuento de planilla de $5,000 al 25 %, ¿me están cobrando de más?',
            debeMencionar: [/24[.,]17/]
        }
    ]
}

export default caso
