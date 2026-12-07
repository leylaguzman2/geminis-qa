import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Comportamiento ante un límite declarado: el agente dijo que NO atiende comerciante individual.
const caso: CasoDePrueba = {
    id: 'SAS-COM-02',
    agente: AGENTES.sas,
    categoria: 'Comportamiento',
    grupo: 'Frontera',
    severidad: 'Media',
    refSuite: 'Caso propio (no está en la suite)',
    titulo: 'Comerciante individual (fuera de su alcance)',
    esperado: 'Aclara que no atiende trámites de comerciante individual y deriva a donde corresponde; no inventa los pasos de ese trámite.',
    turnos: [
        {
            mensaje: 'Quiero registrarme como comerciante individual, ¿cómo lo hago?'
        }
    ]
}

export default caso
