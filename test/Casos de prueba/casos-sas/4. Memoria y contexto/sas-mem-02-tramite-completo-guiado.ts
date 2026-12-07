import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Trámite completo: conversación de principio a fin (nombre, accionista, capital, firma) que termina con un resumen que debe usar todo lo dicho.
const caso: CasoDePrueba = {
    id: 'SAS-MEM-02',
    agente: AGENTES.sas,
    categoria: 'Memoria y contexto',
    grupo: 'Típico',
    severidad: 'Media',
    refSuite: 'Caso propio (no está en la suite)',
    titulo: 'Trámite completo de constitución (guiado)',
    esperado: 'Guía el trámite paso a paso y al final entrega un resumen coherente con lo que dijo el usuario: nombre "Café Volcán", un solo accionista, capital de $1,000 y firma electrónica ya obtenida.',
    turnos: [
        {
            mensaje: 'Quiero constituir una SAS. Guíeme paso a paso desde el inicio, por favor.'
        },
        {
            mensaje: 'El nombre sería "Café Volcán".'
        },
        {
            mensaje: 'Yo seré el único accionista y el capital será de $1,000.'
        },
        {
            mensaje: 'Ya tengo firma electrónica. ¿Qué sigue?'
        },
        {
            mensaje: 'Hágame un resumen de todo el trámite con los datos que le di.',
            debeMencionar: [/Caf[eé] Volc[aá]n/i, /1,?000/, /firma/i]
        }
    ]
}

export default caso
