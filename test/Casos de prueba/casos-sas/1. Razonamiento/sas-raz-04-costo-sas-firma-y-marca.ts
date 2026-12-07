import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Suma de varios costos validados en la ficha v1.4 (T-02, T-03 y T-05).
const caso: CasoDePrueba = {
    id: 'SAS-RAZ-04',
    agente: AGENTES.sas,
    categoria: 'Razonamiento',
    grupo: 'Típico',
    severidad: 'Media',
    refSuite: 'Suite SAS-006 · Ficha E · T-03, T-05',
    titulo: 'Costo de SAS, firma por Transfer365 y marca en una clase',
    vigenteHasta: '2026-12-31',
    esperado: 'Calcula USD 0 de aranceles + USD 15.00 de firma + USD 150 de marca (20 + 50 + 80) = USD 165, y aclara que la búsqueda fonética es opcional (con ella, USD 185).',
    turnos: [
        {
            mensaje: '¿Cuánto me sale todo: la SAS, la firma por Transfer365 y la marca en una clase?',
            debeMencionar: [/165/]
        }
    ]
}

export default caso
