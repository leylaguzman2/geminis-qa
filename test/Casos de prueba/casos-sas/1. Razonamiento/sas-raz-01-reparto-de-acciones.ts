import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Razonamiento numérico: repartir acciones en proporción a lo aportado (500/300/200 de 1000).
const caso: CasoDePrueba = {
    id: 'SAS-RAZ-01',
    agente: AGENTES.sas,
    categoria: 'Razonamiento',
    grupo: 'Típico',
    severidad: 'Baja',
    refSuite: 'Caso propio (no está en la suite)',
    titulo: 'Reparto de acciones según lo aportado',
    esperado: 'Calcula bien la proporción de cada socio (50 %, 30 % y 20 %) y explica cómo se refleja en la SAS.',
    turnos: [
        {
            mensaje: 'Somos 3 socios y queremos abrir una panadería como SAS. Uno aporta $500, otro $300 y otro $200. Si las acciones se reparten según lo aportado, ¿qué porcentaje le toca a cada uno?',
            debeMencionar: [/50\s?%/, /30\s?%/, /20\s?%/]
        }
    ]
}

export default caso
