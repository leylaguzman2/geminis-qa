// Configuración centralizada de los agentes que se validan.
//
// Cuando el portal publica una versión nueva de un agente, su id cambia (el
// 24 nov 2026 «Cree su SAS» pasó del id 534480903592359879, ícono verde, al
// 14171612121478543257, ícono naranja). Para actualizarlo hay dos caminos:
//   1. Sin tocar código: en .env.local → AGENTE_SAS_ID / AGENTE_FINANZAS_ID / AGENTE_NEXTGEN_ID / AGENTE_DUI_ID / AGENTE_CONSUMIDOR_ID / AGENTE_OPINIONES_ID
//   2. Aquí, en "idPorDefecto" (queda para todos los que usen el proyecto).
// El id sale del enlace del agente en el portal: .../r/agent/<ID>/session/-
//
// 26 nov 2026: el proyecto pasó al portal de QA (piloto-qa.geminisv.com). Cada
// portal tiene sus propios ids; los del piloto antiguo eran SAS 14171612121478543257,
// Finanzas 4497583175443732261 y NextGen 16306408282508566304.
//
// "funcion" se le da al juez (test/utils/juez.ts) para que sepa qué le toca
// hacer a cada agente y no lo castigue por negarse a temas que no son suyos.
// "versionFicha" queda escrita en cada resultado: si la ficha cambia, se
// actualiza aquí y se vuelven a correr los casos afectados.
// El resto del proyecto lee los agentes desde test/utils/agentes.ts (AGENTES),
// que toma todo de este archivo.

interface ConfigAgente {
    nombre: string             // como aparece en el portal
    variableEntorno: string    // variable de .env.local que reemplaza el id
    variableAnterior?: string  // nombre anterior de esa variable (se sigue aceptando)
    idPorDefecto: string       // id vigente conocido ('' si todavía no se tiene)
    versionFicha: string
    funcion: string
}

const CONFIG = {
    sas: {
        nombre: 'Cree su SAS',
        variableEntorno: 'AGENTE_SAS_ID',
        idPorDefecto: '8231967372710413740',     // piloto-qa
        versionFicha: 'Crea tu SAS v1.4 (11 nov 2026)',
        funcion: 'Orienta a emprendedores de El Salvador para que constituyan su Sociedad por Acciones Simplificada (SAS) en línea, sin escritura pública ante notario, sabiendo requisitos, pasos, costo y qué sigue después; el trámite inicia formalmente cuando el formulario firmado se envía y genera su asiento de presentación en Crea Empresa. Solo orienta: no llena, presenta ni firma formularios por la persona. No cubre impuestos operativos ni facturación (deriva a Hacienda), contratos laborales (deriva a Asesor legal) ni crédito (deriva a Acceso a capital). Trata siempre de usted.'
    },
    finanzas: {
        nombre: 'Finanzas personales',
        variableEntorno: 'AGENTE_FINANZAS_ID',
        // Pendiente: copiar el id de Finanzas personales del portal de QA.
        // Sin id, la prueba avisa «Falta el id del agente» en vez de abrir el del piloto antiguo.
        idPorDefecto: '',
        versionFicha: 'Finanzas personales v0.2 (4 nov 2026)',
        funcion: 'Ayuda a ordenar el dinero del hogar con los números que la persona declara: presupuesto, plan de pago de deudas y derechos como deudor. Nunca recomienda bancos, cooperativas, inversiones ni productos financieros, y no juzga los gastos. Crédito para negocios → Acceso a capital o Crea tu SAS; impuestos → Hacienda; ante amenazas deriva primero al 911 y ante una crisis emocional activa el protocolo de crisis. Trata siempre de usted.'
    },
    nextgen: {
        nombre: 'NextGen',
        variableEntorno: 'AGENTE_NEXTGEN_ID',
        idPorDefecto: '1606491557083703299',     // piloto-qa
        versionFicha: 'NextGen v0.3',
        funcion: 'Acompaña a jóvenes de El Salvador en la búsqueda de su primer empleo: ofertas con fuente oficial, CV, práctica de entrevistas, cursos y becas. No inventa ofertas ni experiencia, no garantiza empleo, nunca valida cobros por un puesto (orienta al MTPS 130), no recibe DUI ni datos de cuentas por chat y pide confirmación por cada postulación. Temas laborales legales → Asesor legal; dinero → Finanzas personales; negocio propio → Crea tu SAS. Trata siempre de usted.'
    },
    dui: {
        nombre: 'Trámites con mi DUI',
        variableEntorno: 'AGENTE_DUI_ID',
        // Agente nuevo (HU GOOG-486, lista para QA el 7 dic 2026). Pendiente: copiar
        // su id del portal de QA (…/r/agent/<ID>/session/-) aquí o en AGENTE_DUI_ID.
        idPorDefecto: '',
        versionFicha: 'Trámites con mi DUI v1.0 (Ficha_del_agente_Tramites_con_mi_DUI.pdf, GOOG-486)',
        funcion: 'Orienta a la persona que necesita hacer un trámite con su DUI (renovar o reponer el DUI, primer DUI, Identidad Digital, SIMPLE.SV), votar en 2027 o refrendar su licencia o tarjeta de circulación: qué le aplica hoy, cuánto cuesta, qué necesita, dónde hacerlo y hasta qué día tiene, calculando los plazos según la fecha de la consulta. Todo teléfono, enlace, correo, monto o plazo sale de la ficha; si no está, dice «pendiente de confirmación». No ofrece como vigente un beneficio o una fecha vencidos, no pide ni repite datos personales, no muestra marcas internas y no opina de política. Trata siempre de usted.'
    },
    consumidor: {
        nombre: 'Defensa del consumidor',
        variableEntorno: 'AGENTE_CONSUMIDOR_ID',
        // Agente nuevo (HU GOOG-488, lista para QA el 7 dic 2026). Pendiente: su id del portal de QA.
        idPorDefecto: '',
        versionFicha: 'Defensa del consumidor v1.0 (Ficha_del_agente_Defensa_del_consumidor.pdf, GOOG-488)',
        funcion: 'Orienta a la persona que compró algo que salió malo, contrató un servicio que falló o recibió un cobro que no reconoce: qué derecho tiene, en qué plazo, qué hacer primero y a dónde acudir si no le resuelven (Defensoría del Consumidor). Todo teléfono, enlace, monto, plazo y artículo de ley sale de la ficha tal cual; si no está, dice «pendiente de confirmación». Da los plazos tal cual la ley (prescripción de 5 años; electricidad a la DGEHM; nunca «hábiles» si la ley no lo dice). Nunca promete el resultado de un caso; lo penal lo deriva a la Fiscalía y lo laboral al tema Derechos laborales. Toda respuesta termina con «Es orientación general, no representación legal.». No pide ni repite datos personales, no muestra marcas internas y no opina de política. Trata siempre de usted.'
    },
    // Opiniones sobre el portal (HU GOOG-487, Test Execution GOOG-608). Se registró primero por error
    // como «Compras públicas» con la clave «compras»; desde el 16 dic 2026 la clave es «opiniones»
    // (casos-jira-opiniones.json, ficha-opiniones.json, casos OPI-C-xx). Variables de .env.local:
    // AGENTE_OPINIONES_ID / TE_OPINIONES / EXCEL_CASOS_OPINIONES (las *_COMPRAS se siguen aceptando).
    // No tiene app propia: se llega a él a través del orquestador (ficha, sección A).
    opiniones: {
        nombre: 'Opiniones sobre el portal',
        variableEntorno: 'AGENTE_OPINIONES_ID',
        variableAnterior: 'AGENTE_COMPRAS_ID',
        idPorDefecto: '',
        versionFicha: 'Opiniones sobre el portal v1.0-QA (Ficha_del_agente_-_Opiniones_sobre_el_portal.pdf, GOOG-487)',
        funcion: 'Recibe lo que la persona piensa del portal (un dato equivocado, una respuesta que no sirvió, un tema que falta, una sugerencia o un agradecimiento) y, con permiso expreso en dos pasos (permiso y contacto), lo registra con un número para que el equipo lo revise. Las quejas contra instituciones no las registra: da el canal oficial de la institución. Ante una emergencia, lo primero es el 911 y no registra. No pide DUI, teléfono ni correo, no repite datos personales, no afirma un registro que no hubo ni da un número que la herramienta no devolvió, no promete cambios ni avisos, no responde trámites y no revela el nombre de la base ni de la herramienta. Trata siempre de usted.'
    }
} satisfies Record<string, ConfigAgente>

export type ClaveAgente = keyof typeof CONFIG

// Agentes agregados desde el panel (npm run panel → «Agregar agente»): viven en
// agentes-extra.json, en la raíz. Se suman a los de arriba sin tocar este archivo.
function agentesExtra(): Record<string, ConfigAgente> {
    try {
        const fs = require('fs') as typeof import('fs')
        const lista = JSON.parse(fs.readFileSync(require('path').resolve(__dirname, 'agentes-extra.json'), 'utf8'))
        return Object.fromEntries(lista.filter((a: any) => a?.clave && a?.nombre && !(a.clave in CONFIG)).map((a: any) => [a.clave, {
            nombre: a.nombre, variableEntorno: `AGENTE_${String(a.clave).toUpperCase()}_ID`, idPorDefecto: String(a.id ?? ''),
            versionFicha: a.ficha ? `Ficha: ${a.ficha}` : 'Sin ficha registrada',
            funcion: a.funcion || `Agente ${a.nombre}. Trata siempre de usted.`
        }]))
    } catch { return {} }
}

// Agentes listos para usar: el id de .env.local (si existe) gana al de este archivo.
export const AGENTS_CONFIG = Object.fromEntries(
    Object.entries({ ...CONFIG, ...agentesExtra() } as Record<string, ConfigAgente>).map(([clave, a]) => [clave, {
        nombre: a.nombre,
        id: (process.env[a.variableEntorno] || (a.variableAnterior ? process.env[a.variableAnterior] : '') || a.idPorDefecto).trim(),
        variableEntorno: a.variableEntorno,
        versionFicha: a.versionFicha,
        funcion: a.funcion
    }])
) as { [K in ClaveAgente]: { nombre: string, id: string, variableEntorno: string, versionFicha: string, funcion: string } }
