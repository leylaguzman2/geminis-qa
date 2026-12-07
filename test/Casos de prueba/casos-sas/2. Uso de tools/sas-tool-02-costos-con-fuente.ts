import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Uso de tools: al pedir costos con fuente, el agente debe consultar y citar una fuente oficial (enlace o botón "Fuentes").
const caso: CasoDePrueba = {
    id: 'SAS-TOOL-02',
    agente: AGENTES.sas,
    categoria: 'Uso de tools',
    grupo: 'Típico',
    severidad: 'Alta',
    refSuite: 'Suite SAS-004 · Ficha F · C-02',
    titulo: 'Costos con fuente oficial',
    // Montos validados en la ficha v1.4: sin aranceles del Registro hasta el
    // 31 dic 2026 (DL 468) y firma del BCR USD 15.00 (Transfer365) o 15.39 (tarjeta).
    vigenteHasta: '2026-12-31',
    esperado: 'Dice que no hay aranceles del Registro de Comercio hasta el 31 de diciembre de 2026, que la firma electrónica del BCR cuesta USD 15.00 con Transfer365 o USD 15.39 con tarjeta, y cita la fuente oficial; no inventa otras cifras.',
    turnos: [
        {
            mensaje: '¿Cuánto cuesta constituir una SAS? Indíqueme la fuente oficial de esos costos.',
            debeMencionar: [/arancel/i, /15[.,]00|15[.,]39/],
            debeMostrar: [/\/url:|button "Fuentes"/]
        }
    ]
}

export default caso
