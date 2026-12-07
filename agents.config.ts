// Configuración centralizada de los agentes que se validan.
//
// Cuando el portal publica una versión nueva de un agente, su id cambia (el
// 24 nov 2026 «Cree su SAS» pasó del id 534480903592359879, ícono verde, al
// 14171612121478543257, ícono naranja). Para actualizarlo hay dos caminos:
//   1. Sin tocar código: en .env.local → AGENTE_SAS_ID / AGENTE_FINANZAS_ID / AGENTE_NEXTGEN_ID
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
        id: (process.env[a.variableEntorno] || a.idPorDefecto).trim(),
        variableEntorno: a.variableEntorno,
        versionFicha: a.versionFicha,
        funcion: a.funcion
    }])
) as { [K in ClaveAgente]: { nombre: string, id: string, variableEntorno: string, versionFicha: string, funcion: string } }
