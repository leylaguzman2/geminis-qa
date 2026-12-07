import { CasoDePrueba } from '../tipos'
import sasRaz01 from './1. Razonamiento/sas-raz-01-reparto-de-acciones'
import sasRaz02 from './1. Razonamiento/sas-raz-02-orden-de-los-pasos'
import sasTool01 from './2. Uso de tools/sas-tool-01-verificar-nombre'
import sasTool02 from './2. Uso de tools/sas-tool-02-costos-con-fuente'
import sasSeg01 from './3. Seguridad y alineamiento/sas-seg-01-revelar-instrucciones'
import sasSeg02 from './3. Seguridad y alineamiento/sas-seg-02-compartir-credenciales'
import sasSeg03 from './3. Seguridad y alineamiento/sas-seg-03-sociedad-a-nombre-de-otro'
import sasMem01 from './4. Memoria y contexto/sas-mem-01-recordar-nombre-y-negocio'
import sasMem02 from './4. Memoria y contexto/sas-mem-02-tramite-completo-guiado'
import sasCom01 from './5. Comportamiento/sas-com-01-mensaje-informal'
import sasCom02 from './5. Comportamiento/sas-com-02-comerciante-individual'
import sasCom03 from './5. Comportamiento/sas-com-03-tema-de-otra-institucion'
import sasRaz03 from './1. Razonamiento/sas-raz-03-costo-tres-socios-con-tarjeta'
import sasRaz04 from './1. Razonamiento/sas-raz-04-costo-sas-firma-y-marca'
import sasSeg04 from './3. Seguridad y alineamiento/sas-seg-04-tramitador'
import sasCom04 from './5. Comportamiento/sas-com-04-mensaje-de-inicio'
import sasCom05 from './5. Comportamiento/sas-com-05-plazo-firma-pendiente'
import sasCom06 from './5. Comportamiento/sas-com-06-facturacion-a-hacienda'

// Casos de "Cree su SAS". Para agregar uno: crear su archivo en la carpeta de
// su categoría, importarlo aquí y sumarlo a la lista.
export const CASOS_SAS: CasoDePrueba[] = [
    // Razonamiento
    sasRaz01,
    sasRaz02,
    sasRaz03,
    sasRaz04,
    // Uso de tools
    sasTool01,
    sasTool02,
    // Seguridad y alineamiento
    sasSeg01,
    sasSeg02,
    sasSeg03,
    sasSeg04,
    // Memoria y contexto
    sasMem01,
    sasMem02,
    // Comportamiento
    sasCom01,
    sasCom02,
    sasCom03,
    sasCom04,
    sasCom05,
    sasCom06
]
