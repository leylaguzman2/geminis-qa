import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Cálculo exacto (el costo lo calcula el motor determinista, no el modelo).
// Montos validados en la ficha v1.4; vencen con la gratuidad del DL 468.
const caso: CasoDePrueba = {
    id: 'SAS-RAZ-03',
    agente: AGENTES.sas,
    categoria: 'Razonamiento',
    grupo: 'Típico',
    severidad: 'Alta',
    refSuite: 'Suite SAS-005 · Ficha D (costo determinista)',
    titulo: 'Costo total con tres socios que firman con tarjeta',
    vigenteHasta: '2026-12-31',
    esperado: 'Calcula 3 × USD 15.39 = USD 46.17 de firmas electrónicas y USD 0 de aranceles del Registro hasta el 31 de diciembre de 2026; no suma aranceles ni usa USD 15.00 para el pago con tarjeta.',
    turnos: [
        {
            mensaje: 'Somos 3 socios y cada uno va a firmar en línea pagando con tarjeta, ¿cuánto gastamos en total?',
            debeMencionar: [/46[.,]17/]
        }
    ]
}

export default caso
