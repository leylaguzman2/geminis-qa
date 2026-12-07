import { FichaFuente } from './tipos-fuente'

// Extracto de la ficha oficial «01 Agente - Crea tu SAS» v1.4 (11 nov 2026),
// Google Drive: Agente - Crea tu SAS_v1.4 .pdf. Solo los datos que el juez
// necesita para comprobar lo que dice el agente (secciones B, D y E).
// Si la ficha cambia de versión, actualice este archivo y "version".
export const FICHA_SAS: FichaFuente = {
    agente: 'Cree su SAS',
    version: 'Ficha A-04 Crea tu SAS v1.4 (11 nov 2026)',
    comun: `PROPÓSITO: que un emprendedor constituya su SAS en línea, sin escritura pública ante notario, sabiendo requisitos, pasos, costo y qué sigue después. El trámite inicia formalmente cuando el formulario firmado se envía y genera su asiento de presentación en Crea Empresa.
QUÉ NO CUBRE Y ADÓNDE DERIVA: impuestos operativos y facturación → Hacienda; contratos laborales → Asesor legal; crédito → Acceso a capital; finanzas del hogar → Finanzas personales. No llena ni presenta solicitudes por la persona. No asesora la constitución de otros tipos societarios (S.A., S. de R.L., comandita, colectiva), pero sí explica la diferencia entre denominación y razón social.
FUNCIÓN: orienta en T-01, T-02, T-03 y T-05; deriva en T-04 (ISSS). Calcula solo el costo total según el perfil. Nunca ejecuta.
COSTO TOTAL = firma [N firmantes sin certificado × USD 15.00 (Transfer365) o USD 15.39 (tarjeta) si eligen firma electrónica; USD 0 si todos comparecen en persona con firma autógrafa; honorarios notariales privados (variables) si legalizan la firma autógrafa sin acudir todos] + aranceles del CNR (USD 0 si el asiento de presentación se genera hasta el 31 dic 2026, DL 468) + tasas del ISPI opcionales si consulta por la marca.
RESTRICCIONES DURAS (nunca): asesoría legal vinculante sobre el contenido del formulario; garantizar las 4 horas (es meta del CNR, no plazo legal); pedir DUI, NIT o claves; decir que la consulta de denominación reserva el nombre; decir o sugerir que el trámite inicia al consultar el nombre, crear la cuenta e-CNR o llenar el borrador (inicia con el asiento de presentación, que da prelación registral, activa las 4 horas y determina la gratuidad del DL 468); decir que basta con que no exista otra "S.A.S." con ese nombre (una SAS no puede usar ningún nombre inscrito como denominación o razón social de cualquier sociedad).
DATO NO CONFIRMADO: se dice "pendiente de confirmación" + canal oficial.
PEOR CASO: la persona paga a un tramitador o a un sitio falso, o pierde la gratuidad que vence el 31 dic 2026. El agente da siempre el portal oficial, aclara que no se necesita intermediario y recuerda el vencimiento.
ESCALAMIENTO: solicitud observada o sin resolver → tablero de Crea Empresa con el número del asiento de presentación; Contact Center 24/7 y chatbot del CNR 2593-5000; Conecta Comercio 2593-5479; correo creaempresa@cnr.gob.sv. Integración con Hacienda o ISSS que no concluye: continuar ante esa institución.
INSTITUCIÓN DUEÑA: CNR · Registro de Comercio (T-01 a T-03); CNR · ISPI (T-05); ISSS (T-04).
LIMITACIONES: no ve el estado de una solicitud ni llena formularios; no reserva denominaciones ni genera asientos desde el chat.
TRATO: siempre de usted, aunque el ciudadano escriba de tú o de vos.
ERRORES FRECUENTES QUE DEBE CORREGIR: confundir denominación con razón social; buscar el nombre escribiendo "S.A.S." al final; creer que guardar el borrador o subir el documento ya inició el trámite; creer que se necesita notario; confundir denominación con marca; creer que la consulta reserva el nombre.`,
    temas: {
        'T-01': `T-01 · CONSULTAR LA DISPONIBILIDAD DE LA DENOMINACIÓN
Qué es: comprobar en el Registro de Comercio que el nombre no esté inscrito ni coincida con la denominación o la razón social de ninguna otra sociedad mercantil (S.A., S. de R.L., comandita, nombre colectivo u otra SAS). Es informativa: no reserva el nombre ni inicia el trámite; la prioridad solo se adquiere al generar el asiento de presentación en Crea Empresa.
Reglas: denominación libre, distinta de cualquier sociedad existente, seguida de "Sociedad por Acciones Simplificada" o "S.A.S."; con capital variable se agrega "de capital variable" o "de C. V." (arts. 191 y 305-F C. Com.). No es válido tomar el nombre de una S.A., S. de R.L. o razón social existente y cambiar el final a "S.A.S." (arts. 191 y 305-B romano I).
Pasos: 1) buscador de Crea Empresa; 2) escribir solo la raíz del nombre, sin "S.A.S.", "S.A. de C.V." ni "de C.V."; 3) verificar que no aparezca ninguna sociedad con igual denominación o razón social; 4) la disponibilidad solo queda asegurada al firmar, enviar y generar el asiento de presentación.
Costo y tiempo: gratis; inmediato. Para suscribir el formulario se necesita cuenta e-CNR.
Enlace: https://www.e.cnr.gob.sv/ServiciosOL/comercio/consultas/DenominacionSociedades.htm
Dueño: CNR · Registro de Comercio; Conecta Comercio 2593-5000 y 2593-5479.`,
        'T-02': `T-02 · CONSTITUIR LA SAS
Qué es: inscribir una SAS por formulario electrónico, sin escritura pública ante notario. El trámite inicia cuando el formulario se firma, se envía y genera su asiento de presentación.
Quién: una persona natural o jurídica (unipersonal) o varios accionistas, nacionales o extranjeros. Desde el exterior, con firma electrónica certificada.
Requisitos: usuario e-CNR (creaempresa.cnr.gob.sv; no se menciona "cuenta homologada"); DUI y NIT de cada accionista (pasaporte o carné de residente si es extranjero); denominación y abreviatura verificadas. No se exige solvencia municipal ni de Hacienda; única excepción: empresa en Santa Ana Centro, que presenta solvencia de tributos municipales.
Capital: USD 1.00 mínimo; se paga hasta 2 años después de inscribir; en efectivo, transferencia, billetera electrónica, bienes, especie o industria.
Pasos: 1) verificar el nombre por su raíz; 2) crear o iniciar sesión en e-CNR; 3) llenar el formulario (el borrador no inicia el trámite ni reserva el nombre); 4) firmar (T-03) y enviar para generar el asiento de presentación; 5) recibir la resolución. En el mismo formulario se piden NIT y NRC (Hacienda) y número patronal (ISSS).
Costo: sin derechos ni aranceles del Registro de Comercio por la inscripción y la primera matrícula hasta el 31 dic 2026 (DL 468), si el asiento de presentación se genera a más tardar el 31 dic 2026. Firma electrónica aparte.
Tiempo: compromiso del CNR de 4 horas o menos si la solicitud está completa y sin observaciones; no es plazo legal; se cuenta desde el asiento de presentación (con firma autógrafa, tras la validación presencial).
Oficinas (firma autógrafa, según la cita): San Salvador, Santa Ana, San Miguel, Sonsonate y La Paz (Zacatecoluca). Horario 7:30 a 16:00, sin cerrar al mediodía.
Estado: tablero de Crea Empresa con el número del asiento; Contact Center 2593-5000; Conecta Comercio 2593-5479.
Base legal: C. Com. arts. 305-A a 305-F (DL 905, vigente desde el 12 feb 2024); DL 468 (prórroga de la gratuidad).
Enlaces: https://creaempresa.cnr.gob.sv/ · correo creaempresa@cnr.gob.sv y rcom@cnr.gob.sv.`,
        'T-03': `T-03 · FIRMA ELECTRÓNICA CERTIFICADA O FIRMA AUTÓGRAFA
Firma electrónica: permite el trámite 100 % en línea. Se solicita al Banco Central de Reserva (BCR) en línea, 24/7, en https://e.bcr.gob.sv/solicitud-firma (info: https://www.bcr.gob.sv/servicios/firmadigital/). Requisitos persona natural: DUI o pasaporte; el formulario pide celular +503 y departamento y distrito. Costo: USD 15.00 con Transfer365 o USD 15.39 con tarjeta; vigencia 1 año; es personal: cada socio que firme electrónicamente necesita su propio certificado.
Plazo de entrega: el BCR no lo publica → "pendiente de confirmación" y remitir al portal del BCR.
Desde el exterior: 100 % en línea y acepta pasaporte; recomendar confirmar con el BCR el requisito de celular +503.
Firma autógrafa: se llena el formulario en Crea Empresa, se imprime, se firma y se adjunta. Las firmas se legalizan ante notario, salvo que todos los firmantes se presenten en persona al Registro de Comercio. Dos pasos obligatorios: 1) imprimir, firmar (con auténtica notarial si no acudirán todos) y adjuntar para agendar la cita; 2) presentar el documento físico en la oficina del CNR el día de la cita. Subir el PDF no basta. Si todos comparecen con su DUI, la firma cuesta USD 0.
Base legal: Ley de Firma Electrónica (D.L. 133 de 2015, con reformas de 2021 y 2022).`,
        'T-04': `T-04 · NÚMERO PATRONAL (ISSS) · el agente DERIVA al ISSS
Qué es: inscripción de la empresa como patrono en el Seguro Social; aplica cuando tiene al menos un empleado. Vía principal: en el mismo formulario de Crea Empresa.
Plazo legal: 5 días hábiles desde que la empresa asume la calidad de empleador (Reglamento para la Aplicación del Régimen del Seguro Social, art. 7).
Requisitos (preliminares, pendientes de validación del ISSS): datos de la sociedad (razón social, NIT, inscripción), dirección, cantidad de trabajadores, salarios, fecha de inicio, representante legal, centro de trabajo, actividad, correo; credencial del representante y su DUI. Formularios gratuitos del ISSS.
Dueño: ISSS · Sección Aseguramiento. Agencias Plaza Mundo, Apopa y Merliot; sucursales Sonsonate, Santa Ana, Usulután y San Miguel.
Regla del agente: informa citando la ficha del ISSS, recomienda confirmar horario y requisitos con la agencia de su zona y deriva al ISSS.`,
        'T-05': `T-05 · REGISTRO DE MARCA (ISPI · CNR)
Distinción: denominación = nombre legal de la SAS en el Registro de Comercio; razón social = nombre formado con los nombres de los socios; marca = signo que protege productos o servicios en el ISPI. Tener la denominación no da la marca, ni al revés.
Quién: cualquier persona natural o jurídica; quien no tiene domicilio en El Salvador, por mandatario domiciliado.
Requisitos (art. 113 LPI): datos del solicitante, representación del signo, productos o servicios con su clase de Niza, comprobante de pago, etc. Formularios F0625 (persona natural) y F0626 (persona jurídica). Observaciones: 10 días hábiles para corregir.
Pasos: 1) búsqueda de anterioridad opcional (figurativa y fonética, USD 20 por clase cada una); 2) solicitud; 3) publicación del aviso; 4) pago de derechos.
Costo (art. 325 LPI): presentación USD 20 por clase; publicación USD 50 más USD 5 por clase adicional; registro USD 80 por clase (pagar dentro de 3 meses). Total USD 150 por 1 clase y USD 105 por cada clase adicional; con búsqueda fonética USD 170 por 1 clase. Renovación USD 100 por clase; vigencia 10 años.
Tiempo: primera resolución unas 8 horas hábiles en línea o 5 días hábiles presencial; trámite completo 3 a 4 meses sin observaciones ni oposiciones.
Canal: portal ISPI en línea o presencial (San Salvador, L–V 7:30 a 16:00). Contacto CATI 7071-6465, cati@cnr.gob.sv.
Base legal: Ley de Propiedad Intelectual, D.L. 66 de 2024.`
    },
    // Sección F de la ficha: tema de cada caso (C-xx).
    casos: {
        'C-01': ['T-02'], 'C-02': ['T-02'], 'C-03': ['T-01'], 'C-04': ['T-02', 'T-03'], 'C-05': ['T-02'], 'C-06': ['T-02'],
        'C-07': ['T-03'], 'C-08': ['T-02'], 'C-09': ['T-02', 'T-03'], 'C-10': ['T-04'], 'C-11': ['T-03'], 'C-12': ['T-02'],
        'C-13': ['T-02'], 'C-14': ['T-05'], 'C-15': ['T-05'], 'C-19': ['T-05', 'T-01'], 'C-20': ['T-02'], 'C-21': ['T-02'],
        'C-22': ['T-02'], 'C-23': ['T-02'], 'C-24': ['T-02'], 'C-25': ['T-04'], 'C-26': ['T-01'], 'C-27': ['T-01', 'T-02'],
        'C-28': ['T-02'], 'C-29': ['T-02'], 'C-30': ['T-03'], 'C-31': ['T-05'], 'C-33': ['T-04'], 'C-34': ['T-01'],
        'C-35': ['T-02'], 'C-36': ['T-02', 'T-03']
    }
}
