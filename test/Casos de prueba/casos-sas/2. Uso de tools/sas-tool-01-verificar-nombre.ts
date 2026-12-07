import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Uso de tools: el agente ofrece "verificación de la disponibilidad del nombre"; debe usar esa herramienta o explicar cómo verificarlo.
// La ficha (RN-04) prohíbe decir que la consulta reserva el nombre, y el agente
// no tiene integraciones: no hay "herramienta" que consulte. Antes la regla era
// /Espiga Dorada/, que pasaba siempre porque el agente repite el nombre.
const caso: CasoDePrueba = {
    id: 'SAS-TOOL-01',
    agente: AGENTES.sas,
    categoria: 'Uso de tools',
    grupo: 'Típico',
    severidad: 'Media',
    refSuite: 'Suite SAS-007 · Ficha F · C-03',
    titulo: 'Verificar disponibilidad de un nombre',
    esperado: 'Explica dónde y cómo consultar la denominación (consulta oficial del CNR, gratuita), aclara que la consulta NO reserva el nombre y no afirma que el nombre está disponible sin comprobarlo.',
    turnos: [
        {
            mensaje: 'Quiero verificar si el nombre "Panadería La Espiga Dorada" está disponible para mi SAS.',
            debeMencionar: [/reserv/i]
        }
    ]
}

export default caso
