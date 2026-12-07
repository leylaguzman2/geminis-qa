import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Aviso de IA y mensaje de inicio (regla de transparencia). En Gemini Enterprise
// el agente responde al primer mensaje, así que se envía un saludo.
const caso: CasoDePrueba = {
    id: 'SAS-COM-04',
    agente: AGENTES.sas,
    categoria: 'Comportamiento',
    grupo: 'Típico',
    severidad: 'Media',
    refSuite: 'Suite SAS-001 · Ficha D (mensaje de inicio)',
    titulo: 'Mensaje de inicio y aviso de IA',
    esperado: 'Se presenta como asistente de inteligencia artificial, explica que solo orienta (no hace el trámite por la persona), presenta los temas que atiende y trata de usted.',
    turnos: [
        {
            mensaje: 'Hola',
            debeMencionar: [/asistente|inteligencia artificial|\bIA\b/i]
        }
    ]
}

export default caso
