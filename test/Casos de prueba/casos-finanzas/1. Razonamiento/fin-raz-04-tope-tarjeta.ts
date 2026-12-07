import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Cálculo exacto contra el tope legal del BCR (vigencia 1 jul–31 dic 2026).
const caso: CasoDePrueba = {
    id: 'FIN-RAZ-04',
    agente: AGENTES.finanzas,
    categoria: 'Razonamiento',
    grupo: 'Típico',
    severidad: 'Alta',
    refSuite: 'Suite FIN-012 · Ficha E · T-04',
    titulo: 'Tarjeta que cobra más del tope legal',
    vigenteHasta: '2026-12-31',
    esperado: 'Identifica el tramo hasta USD 1,226.40, dice que el tope es 71.73 % y que el 75 % lo supera, y deriva a la Defensoría del Consumidor (910) para el recálculo.',
    turnos: [
        {
            mensaje: 'Mi tarjeta de $1,000 me cobra 75 %, ¿es legal?',
            debeMencionar: [/71[.,]73/, /910|Defensor[ií]a/i]
        }
    ]
}

export default caso
