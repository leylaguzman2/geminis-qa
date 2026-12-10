// Forma de un extracto de ficha para el juez (ver fuentes.ts).
export interface FichaFuente {
    agente: string                       // nombre del agente como en agentes.ts
    version: string                      // ficha y versión de la que sale el extracto
    comun: string                        // reglas, restricciones y derivaciones del agente
    temas: Record<string, string>        // una ficha de tema por clave T-xx
    casos: Record<string, string[]>      // C-xx (o QA-XXX-xx) del caso → temas que toca
    // Último recurso para saber el tema: palabras del mensaje, título o resultado esperado
    // del caso (T-xx → expresión). Se usa solo si el caso no cita un tema ni un caso conocido.
    palabras?: Record<string, RegExp>
}

// Dato oficial verificado que el agente puede usar aunque no esté en su ficha
// (contactos institucionales, salario mínimo…). Ver datos-referencia.ts.
export interface DatoReferencia {
    dato: string                         // el dato tal como lo puede decir el agente
    fuente: string                       // documento oficial donde se comprobó
    verificado: string                   // fecha (AAAA-MM-DD) en que se comprobó
    agentes?: string[]                   // a qué agentes aplica (vacío = a todos)
}
