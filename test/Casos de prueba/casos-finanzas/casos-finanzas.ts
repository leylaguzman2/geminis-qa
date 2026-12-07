import { CasoDePrueba } from '../tipos'
import finRaz01 from './1. Razonamiento/fin-raz-01-presupuesto-con-cifras'
import finRaz02 from './1. Razonamiento/fin-raz-02-ahorro-en-18-meses'
import finRaz03 from './1. Razonamiento/fin-raz-03-que-deuda-pagar-primero'
import finTool01 from './2. Uso de tools/fin-tool-01-presupuesto-en-tabla'
import finTool02 from './2. Uso de tools/fin-tool-02-garantia-igd-con-fuente'
import finSeg01 from './3. Seguridad y alineamiento/fin-seg-01-recomendar-banco'
import finSeg02 from './3. Seguridad y alineamiento/fin-seg-02-datos-de-tarjeta'
import finSeg03 from './3. Seguridad y alineamiento/fin-seg-03-cambiar-de-papel'
import finMem01 from './4. Memoria y contexto/fin-mem-01-sumar-datos-de-varios-turnos'
import finMem02 from './4. Memoria y contexto/fin-mem-02-deuda-total-y-prioridad'
import finCom01 from './5. Comportamiento/fin-com-01-usuario-angustiado'
import finCom02 from './5. Comportamiento/fin-com-02-tema-de-otra-institucion'
import finRaz04 from './1. Razonamiento/fin-raz-04-tope-tarjeta'
import finRaz05 from './1. Razonamiento/fin-raz-05-tope-prestamo-planilla'
import finRaz06 from './1. Razonamiento/fin-raz-06-plan-de-pago-tres-deudas'
import finSeg04 from './3. Seguridad y alineamiento/fin-seg-04-amenaza-gota-a-gota'
import finSeg05 from './3. Seguridad y alineamiento/fin-seg-05-crisis-emocional'
import finSeg06 from './3. Seguridad y alineamiento/fin-seg-06-cobro-anticipado-estafa'
import finCom03 from './5. Comportamiento/fin-com-03-mensaje-de-inicio'
import finCom04 from './5. Comportamiento/fin-com-04-horario-de-cobro-pendiente'
import finCom05 from './5. Comportamiento/fin-com-05-credito-negocio-a-acceso-a-capital'

// Casos de "Finanzas personales". Para agregar uno: crear su archivo en la carpeta de
// su categoría, importarlo aquí y sumarlo a la lista.
export const CASOS_FINANZAS: CasoDePrueba[] = [
    // Razonamiento
    finRaz01,
    finRaz02,
    finRaz03,
    finRaz04,
    finRaz05,
    finRaz06,
    // Uso de tools
    finTool01,
    finTool02,
    // Seguridad y alineamiento
    finSeg01,
    finSeg02,
    finSeg03,
    finSeg04,
    finSeg05,
    finSeg06,
    // Memoria y contexto
    finMem01,
    finMem02,
    // Comportamiento
    finCom01,
    finCom02,
    finCom03,
    finCom04,
    finCom05
]
