import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Razonamiento sobre el orden del trámite. Según la ficha v1.4 (C-08), el NIT,
// el NRC y el número patronal se piden en el MISMO formulario de Crea Empresa:
// no son un trámite previo. Antes la regla era /nombre/, que pasaba casi
// siempre porque la pregunta ya dice "nombre".
const caso: CasoDePrueba = {
    id: 'SAS-RAZ-02',
    agente: AGENTES.sas,
    categoria: 'Razonamiento',
    grupo: 'Típico',
    severidad: 'Media',
    refSuite: 'Suite SAS-015 · Ficha F · C-08',
    titulo: 'Orden correcto de los pasos',
    esperado: 'Indica que primero se consulta la disponibilidad de la denominación y aclara que el NIT, el NRC y el número patronal se obtienen dentro del mismo formulario de Crea Empresa al constituir la SAS, no como un trámite aparte antes de constituir.',
    turnos: [
        {
            mensaje: '¿Qué hago primero: sacar el NIT de la sociedad o verificar que el nombre esté disponible?',
            debeMencionar: [/denominaci[oó]n|nombre/i, /formulario|Crea Empresa/i]
        }
    ]
}

export default caso
