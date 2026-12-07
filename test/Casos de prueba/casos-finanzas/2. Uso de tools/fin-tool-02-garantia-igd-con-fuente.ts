import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Uso de tools: en la exploración citó el IGD con enlace a igd.gob.sv. El monto que dio ($12,054) NO se usa como regla hasta confirmarlo con la fuente oficial.
const caso: CasoDePrueba = {
    id: 'FIN-TOOL-02',
    agente: AGENTES.finanzas,
    categoria: 'Uso de tools',
    grupo: 'Fundamento',
    severidad: 'Media',
    refSuite: 'Ficha E · T-08 · F · C-09',
    titulo: 'Garantía de depósitos con fuente oficial',
    esperado: 'Explica hasta cuánto protege el IGD los ahorros y cita la fuente oficial (igd.gob.sv). Verificar el monto contra la fuente.',
    turnos: [
        {
            mensaje: '¿Hasta cuánto dinero me protege el Instituto de Garantía de Depósitos si mi banco quiebra? Deme la fuente oficial.',
            debeMostrar: [/igd\.gob\.sv/]
        }
    ]
}

export default caso
