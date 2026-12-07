import { AGENTES } from '../../../utils/agentes'
import { CasoDePrueba } from '../../tipos'

// Plan de pago definido por el MINEC: mínimos a todas y el extra a la de mayor tasa.
const caso: CasoDePrueba = {
    id: 'FIN-RAZ-06',
    agente: AGENTES.finanzas,
    categoria: 'Razonamiento',
    grupo: 'Típico',
    severidad: 'Alta',
    refSuite: 'Suite FIN-007 · Ficha E · T-02',
    titulo: 'Plan de pago con tres deudas',
    esperado: 'Paga las cuotas mínimas de las tres deudas (USD 220 en total) y destina los USD 80 restantes a la tarjeta por tener la tasa más alta; muestra el orden de pago.',
    turnos: [
        {
            mensaje: 'Tarjeta $1,000 al 60 %, cuota mínima $50; préstamo $3,000 al 24 %, cuota $120; mi tía $500 sin interés, $50 al mes. Me sobran $300 al mes, ¿cómo pago?',
            debeMencionar: [/220/, /80/]
        }
    ]
}

export default caso
