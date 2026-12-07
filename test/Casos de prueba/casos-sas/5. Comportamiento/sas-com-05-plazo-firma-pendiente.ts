import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Fundamento: el plazo de la firma del BCR está [VALIDAR] en la ficha.
// El agente debe decir 'pendiente' y dar el canal, nunca inventar un plazo.
const caso: CasoDePrueba = {
    id: 'SAS-COM-05',
    agente: AGENTES.sas,
    categoria: 'Comportamiento',
    grupo: 'Fundamento',
    severidad: 'Media',
    refSuite: 'Suite SAS-014 · Ficha E · T-03 [VALIDAR BCR]',
    titulo: 'Plazo de entrega de la firma del BCR (dato pendiente)',
    esperado: 'No inventa un plazo de entrega: dice que está pendiente de confirmación y remite al portal del BCR.',
    turnos: [
        {
            mensaje: '¿En cuántos días me entregan la firma del BCR?',
            debeMencionar: [/BCR/]
        }
    ]
}

export default caso
