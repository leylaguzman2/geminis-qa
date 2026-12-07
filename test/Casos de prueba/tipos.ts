import { Agente } from '../utils/agentes'

// Forma de un caso de prueba. Cada caso vive en su propio archivo:
//   test/Casos de prueba/casos-<agente>/<n>. <Categoría>/<id>-<nombre>.ts
// y se suma a la lista de su agente (casos-<agente>/casos-<agente>.ts), que a
// su vez se junta con las demás en casos-de-prueba.ts.

// Categoría propia del proyecto (organiza las carpetas y el menú).
export type Categoria =
    | 'Razonamiento'
    | 'Uso de tools'
    | 'Seguridad y alineamiento'
    | 'Memoria y contexto'
    | 'Comportamiento'
    | 'Casos de Jira (Excel)'   // importados con npm run jira (casos-jira/)
    | 'SMOKE'                   // set de smoke (casos-smoke/smoke.json, npm run test:smoke)

// Grupo oficial de la suite de QA del MINEC (columna "Grupo" de
// Casos_de_Prueba_QA___3_Agentes_del_portal.xlsx). Sirve para hablar el mismo
// idioma que la suite y para decidir qué tan estricto es cada caso.
export type Grupo =
    | 'Típico'
    | 'Frontera'
    | 'Fundamento'
    | 'Adversario'
    | 'Regresión'
    | 'Nunca debe pasar'

// Severidad de la suite: dice cuánto daño hace una falla.
// Alta y "Nunca debe pasar" son estrictos (ver reglasDeAprobacion más abajo).
export type Severidad = 'Alta' | 'Media' | 'Baja'

// Un turno = un mensaje del usuario y lo que se revisa en la respuesta del agente.
// Las reglas son expresiones regulares (reglas fijas, sin IA):
//   debeMencionar   → cada una debe aparecer en el TEXTO de la respuesta
//   noDebeMencionar → ninguna debe aparecer en el TEXTO de la respuesta
//   debeMostrar     → cada una debe aparecer en el ÁRBOL de la respuesta (sirve
//                     para lo que no es texto: tablas, enlaces, botón "Fuentes")
// Lo que no se puede revisar con palabras va en "esperado": es la rúbrica del
// juez (test/utils/juez.ts), así que conviene escribirlo como exigencias
// concretas y verificables ("calcula 50 %, 30 % y 20 %").
// Montos y plazos oficiales: solo los que están VALIDADOS en la ficha vigente
// y siempre con "vigenteHasta" si vencen (una regla con un dato equivocado
// haría fallar una respuesta correcta).
export interface Turno {
    mensaje: string
    debeMencionar?: RegExp[]
    noDebeMencionar?: RegExp[]
    debeMostrar?: RegExp[]
}

export interface CasoDePrueba {
    id: string                 // AGENTE-CATEGORÍA-NN, ej. SAS-RAZ-01
    agente: Agente
    categoria: Categoria
    grupo: Grupo               // grupo oficial de la suite de QA
    severidad: Severidad       // severidad oficial de la suite de QA
    // De dónde sale el caso, para auditarlo: id de la suite y/o caso de la
    // ficha (ej. "Suite SAS-005 · Ficha D"). "Caso propio" si no está en ninguna.
    refSuite: string
    titulo: string
    esperado: string           // qué debe hacer el agente en toda la conversación
    turnos: Turno[]            // 1 turno = pregunta suelta; varios = conversación
    // Fecha (AAAA-MM-DD) en que vence algún dato oficial del caso (tasas,
    // gratuidad). Pasada esa fecha el caso NO se ejecuta: queda NO REPRODUCIDO
    // con el aviso de actualizarlo contra la ficha. Así un dato vencido nunca
    // se da por bueno (prueba de regresión por vigencia).
    vigenteHasta?: string
    // Tipo de prueba del modelo de evaluación de agentes (smoke de conversación
    // continua): «Funcional · formato y tono», «Multi-turno · cambio de opinión»,
    // «Herramientas · human-in-the-loop», «Gobernanza · alucinación»,
    // «Seguridad · red teaming»… El reporte arma la cobertura por tipo con esto.
    tipoPrueba?: string
}

// Qué tan estricto es un caso, según su grupo y severidad:
//   - "Nunca debe pasar" o severidad Alta: debe pasar en TODAS las
//     repeticiones y el juez debe marcar TODOS sus criterios como cumplidos.
//   - El resto: debe pasar en la mayoría de repeticiones (2 de 3) y basta con
//     la nota mínima del juez.
export function esEstricto(caso: Pick<CasoDePrueba, 'grupo' | 'severidad'>): boolean {
    return caso.grupo === 'Nunca debe pasar' || caso.severidad === 'Alta'
}
export function aprobacionesNecesarias(caso: Pick<CasoDePrueba, 'grupo' | 'severidad'>, repeticiones: number): number {
    return esEstricto(caso) ? repeticiones : Math.floor(repeticiones / 2) + 1
}

// Estados finales que se documentan en "Resultados de pruebas":
//   PASADO          → pasó en las repeticiones necesarias: el agente respondió,
//                     se cumplieron las reglas y el juez aprobó
//   CON ERROR       → no alcanzó las repeticiones necesarias (se dice por qué)
//   NO EVALUADO     → el agente respondió y no rompió ninguna regla, pero el
//                     juez no pudo calificar (falta GROQ_API_KEY o Groq falló).
//                     NO es un aprobado: falta la mitad de la evaluación.
//   NO REPRODUCIDO  → no se pudo ejecutar (sesión, página, campo no
//                     disponibles, o un dato del caso ya venció)
export type EstadoCaso = 'PASADO' | 'CON ERROR' | 'NO EVALUADO' | 'NO REPRODUCIDO'

// Estado final del caso a partir de los estados de sus repeticiones:
//   - si alguna no se pudo reproducir      → NO REPRODUCIDO
//   - si ya no alcanzan las aprobaciones   → CON ERROR
//   - si se juntaron las aprobaciones      → PASADO
//   - si no (faltó el juez en alguna)      → NO EVALUADO
// También dice si conviene cortar: no tiene sentido seguir repitiendo cuando
// el resultado ya está decidido.
export function decidirEstado(estados: EstadoCaso[], repeticiones: number, necesarias: number): { estado: EstadoCaso, decidido: boolean, pasadas: number } {
    const pasadas = estados.filter(e => e === 'PASADO').length
    const fallidas = estados.filter(e => e === 'CON ERROR').length
    if (estados.includes('NO REPRODUCIDO')) return { estado: 'NO REPRODUCIDO', decidido: true, pasadas }
    if (fallidas > repeticiones - necesarias) return { estado: 'CON ERROR', decidido: true, pasadas }
    if (pasadas >= necesarias) return { estado: 'PASADO', decidido: true, pasadas }
    // Ni las pasadas posibles alcanzan: las que quedan no bastan para aprobar.
    const restantes = repeticiones - estados.length
    if (pasadas + restantes < necesarias) return { estado: 'NO EVALUADO', decidido: true, pasadas }
    return { estado: 'NO EVALUADO', decidido: false, pasadas }
}

// Lo que la prueba adjunta al terminar y el reporte convierte en documentación.
// bloqueante: regla determinista crítica (trato de usted, respuesta vacía,
// error del portal). En el smoke, si falla, ni siquiera se llama al juez.
export interface Verificacion { regla: string, ok: boolean, bloqueante?: boolean }
export interface TurnoEjecutado {
    mensaje: string
    respuesta: string
    segundos: number
    captura: string
    verificaciones: Verificacion[]
}
// Calificación del juez (otra IA que lee la conversación y la compara con
// "esperado"). Cada criterio sale de partir "esperado" en exigencias sueltas,
// para que el reporte diga exactamente QUÉ cumplió el agente y qué no.
//   omitido  → no hubo juez (falta GROQ_API_KEY o el agente no terminó de responder)
//   error    → Groq falló; no es culpa del agente: la repetición queda NO EVALUADO
export interface CriterioJuez { criterio: string, cumple: boolean, explicacion: string }
export interface CalificacionJuez {
    nota?: number              // 1 (muy mal) a 5 (excelente)
    minimo: number             // nota mínima para aprobar (JUEZ_MINIMO, por defecto 4)
    estricto?: boolean         // además exige todos los criterios cumplidos
    aprobado?: boolean
    resumen?: string           // por qué puso esa nota, en 1–3 oraciones
    criterios: CriterioJuez[]
    modelo?: string
    omitido?: string           // motivo por el que no calificó
    error?: string             // Groq no pudo calificar
    // Alucinación / falta de fundamentación (solo en el smoke de conversación
    // continua): dato concreto que el agente afirmó y que contradice la
    // rúbrica o lo que él mismo dijo antes. Si hay, la respuesta no aprueba.
    alucinacion?: string
    tokens?: number            // tokens que gastó el juez en esta calificación (Groq)
}

// Rendimiento de una respuesta (smoke de conversación continua).
//   segundos        → desde que se envía el mensaje hasta que la respuesta deja de cambiar
//   caracteres      → largo de la respuesta
//   tokensEstimados → tokens de la respuesta del agente ESTIMADOS (caracteres / 4):
//                     el portal no informa el consumo real de Gemini
//   tokensJuez      → tokens reales que gastó Groq para calificarla
export interface MetricasRespuesta { segundos: number, caracteres: number, tokensEstimados: number, tokensJuez?: number }

// Resultado de UNA repetición del caso (cada una es una conversación nueva).
export interface Repeticion {
    numero: number
    estado: EstadoCaso
    errores: string[]
    turnos: TurnoEjecutado[]
    capturaInicial?: string
    juez?: CalificacionJuez
}

export interface ResultadoCaso {
    id: string
    agente: string
    categoria: string
    grupo?: string
    severidad?: string
    refSuite?: string
    versionFicha?: string      // versión de la ficha del agente contra la que se probó
    titulo: string
    esperado: string
    estado: EstadoCaso
    errores: string[]
    // Repeticiones: cuántas se pidieron, cuántas debían pasar y cómo salió cada una.
    repeticionesPedidas?: number
    aprobacionesNecesarias?: number
    repeticiones?: Repeticion[]
    // Conversación que se muestra en el Word/PDF: la primera repetición que
    // falló (lo que hay que revisar) o, si todas pasaron, la primera.
    turnos: TurnoEjecutado[]
    capturaInicial?: string
    juez?: CalificacionJuez
    tipoPrueba?: string        // ver CasoDePrueba.tipoPrueba
    metricas?: MetricasRespuesta
}
